# IPSec VPN — Technical Background

This module is the theory of the course. It is written to stand on its own, so it can be uploaded to NotebookLM to produce a video, an audio overview, slides and a quiz. It does not depend on the lab files.

**Audience.** An engineer with some networking and security experience who has not worked with IPsec for a while. The module starts with a short refresher and then goes down to packet level: header fields, the IKE exchanges message by message, and how real deployments are designed and troubleshot.

**Current as of:** December 2026. Software references use strongSwan 6.0 (the open-source IPsec implementation used in the labs) and Linux kernel IPsec (XFRM).

---

## 1. Why IPsec still matters

A **virtual private network (VPN)** carries private traffic across a network you do not trust, usually the internet, so that it stays confidential, unmodified and reaches only the intended peer.

IPsec is the IETF standard for doing this **at the IP layer**. Because it protects whole IP packets, it works for any application and any transport protocol (TCP, UDP, ICMP) without changes to the application. That property explains where IPsec is used today:

- **Site-to-site VPNs** between offices, data centres and clouds. Every major cloud's managed VPN service (for example AWS Site-to-Site VPN, Azure VPN Gateway, Google Cloud VPN) is IPsec with IKEv2.
- **SD-WAN overlays**, where branch appliances build IPsec tunnels between sites and to the cloud.
- **SSE and SASE site connectivity.** Branch firewalls, routers and SD-WAN appliances send site traffic to the security service edge over **IPsec (or GRE) tunnels**. This protects every device at the site, including IoT devices that cannot run an agent.
- **Remote access** for users, using IKEv2 clients built into Windows, macOS, iOS, Android and Linux, or vendor clients.
- **Host-to-host protection** inside data centres, for example encrypting traffic between Kubernetes nodes.

Alternatives exist: TLS-based VPNs (SSL VPNs), WireGuard, and zero-trust network access (ZTNA) that brokers access per application. They complement IPsec rather than replace it. Site-to-site connectivity in particular remains dominated by IPsec because it is standardized, interoperable between vendors and supported in hardware.

---

## 2. Networking refresher

### 2.1 The IPv4 header

Every IPv4 packet starts with a 20-byte header (more if options are present). The fields that matter for IPsec:

| Field | Size | Why it matters for IPsec |
|---|---|---|
| Version, IHL | 4 + 4 bits | Fixed for a given packet |
| DSCP/ECN (Type of Service) | 8 bits | **Mutable**: routers may change it, so AH cannot protect it |
| Total Length | 16 bits | Changes when IPsec adds headers |
| Identification, Flags, Fragment Offset | 32 bits | Flags and offset are **mutable**; fragmentation interacts with IPsec overhead |
| TTL | 8 bits | **Mutable**: decremented by every router |
| **Protocol** | 8 bits | Identifies the next header: 6 = TCP, 17 = UDP, 1 = ICMP, **50 = ESP**, **51 = AH**, 4 = IP-in-IP, 47 = GRE |
| Header Checksum | 16 bits | **Mutable**: recalculated by every router |
| Source and Destination Address | 32 + 32 bits | Changed by **NAT**, which breaks AH |

In IPv6 the equivalent of the Protocol field is **Next Header**, and AH and ESP appear as extension headers.

### 2.2 Ports and protocols used by IPsec

| Traffic | Transport | Notes |
|---|---|---|
| IKE (key exchange) | **UDP 500** | Both IKEv1 and IKEv2 |
| IKE after NAT is detected | **UDP 4500** | NAT traversal; ESP is also carried here |
| ESP | **IP protocol 50** | No ports, so plain NAT devices cannot track it |
| AH | **IP protocol 51** | Cannot pass through NAT at all |
| IKE and ESP over TCP | TCP (often 4500 or 443) | RFC 9329, for networks that block UDP |

Firewalls between IPsec peers must allow UDP 500, UDP 4500 and IP protocol 50 (and 51 if AH is used).

### 2.3 MTU and fragmentation

Ethernet links usually carry IP packets of up to **1500 bytes** (the MTU). IPsec adds headers, so a full-size packet no longer fits after encryption. Either it is **fragmented** (slow, and fragments are often dropped by firewalls) or the sender must send smaller packets. Section 13 covers the fixes: Path MTU Discovery and TCP MSS clamping.

---

## 3. Security services and the cryptography behind them

### 3.1 What IPsec protects

| Service | Meaning | Provided by |
|---|---|---|
| **Confidentiality** | Nobody else can read the data | Encryption (ESP) |
| **Data integrity** | Changes in transit are detected | Integrity check value (ESP or AH) |
| **Data origin authentication** | The packet really comes from the peer | Keyed integrity check (ESP or AH) |
| **Anti-replay protection** | Captured packets cannot be re-sent later | Sequence numbers and a replay window |
| **Peer authentication** | You are talking to the right gateway | IKE (pre-shared key, certificates or EAP) |
| **Limited traffic-flow confidentiality** | Observers cannot see inner addresses | Tunnel mode (and padding or IP-TFS) |

### 3.2 Building blocks

- **Symmetric encryption** (for example **AES**) encrypts bulk data with a shared secret key. It is fast and is what protects the actual traffic.
- **Hash functions** (SHA-256, SHA-384) produce a fixed-size digest of data. **HMAC** combines a hash with a secret key to produce a message authentication code, so a receiver who shares the key can verify integrity and origin.
- **AEAD** (authenticated encryption with associated data) ciphers such as **AES-GCM** and **ChaCha20-Poly1305** encrypt and authenticate in one operation. They are the modern default for ESP.
- **Diffie-Hellman (DH) key exchange** lets two peers derive the same secret over an untrusted network, without sending it. Each side sends a public value; each combines its own private value with the other's public value. IPsec calls the DH variants **groups**: for example group 14 (2048-bit modular), group 19 (256-bit elliptic curve, `ecp256`), group 20 (`ecp384`) and group 31 (Curve25519, `x25519`).
- **Digital signatures** (RSA, ECDSA, Ed25519) prove identity with a private key that never leaves the signer, verified with a public key in a **certificate** issued by a trusted certificate authority (CA).
- **Pseudo-random functions (PRFs)** derive many keys from one secret. IKE uses a PRF (for example `prfsha384`) to expand the DH result into separate keys for each direction and purpose.

### 3.3 Perfect forward secrecy (PFS)

If keys are always derived from one long-lived secret, stealing that secret later exposes all recorded traffic. **Perfect forward secrecy** means every key is derived from a fresh DH exchange whose private values are discarded. A later compromise of a gateway's long-term credentials (its PSK or certificate key) does not expose past sessions. In IPsec, PFS for the data keys means performing a new DH exchange whenever a CHILD SA is created or rekeyed (section 9.4).

### 3.4 Post-quantum key exchange

A large quantum computer could break today's DH and elliptic-curve exchanges. Traffic recorded now could be decrypted later ("harvest now, decrypt later"). IKEv2 has been extended so that peers can run **several key exchanges in one negotiation** (RFC 9370, using the IKE_INTERMEDIATE exchange from RFC 9242). The usual design is **hybrid**: a classic exchange (for example X25519) plus a post-quantum key encapsulation mechanism, **ML-KEM** (FIPS 203). The result is at least as strong as the stronger of the two. strongSwan 6.0 and later support this, for example with the proposal keyword `x25519-ke1_mlkem768`.

---

## 4. IPsec architecture

### 4.1 The standards

| RFC | Topic |
|---|---|
| RFC 4301 | Security Architecture for the Internet Protocol (the framework) |
| RFC 4302 | AH — Authentication Header |
| RFC 4303 | ESP — Encapsulating Security Payload |
| RFC 7296 | IKEv2 — Internet Key Exchange version 2 (Internet Standard 79) |
| RFC 2407, 2408, 2409 | IKEv1: the IPsec DOI, ISAKMP and IKE (obsolete but still deployed) |
| RFC 3947, 3948 | NAT traversal: negotiation in IKE, UDP encapsulation of ESP |
| RFC 4555 | MOBIKE — IKEv2 mobility and multihoming |
| RFC 8221, RFC 8247 | Algorithm requirements for ESP/AH and for IKEv2 |
| RFC 9329 | TCP encapsulation of IKE and ESP |
| RFC 9347 | IP-TFS — aggregation and fragmentation for traffic-flow security |
| RFC 9370 | Multiple key exchanges in IKEv2 (used for post-quantum hybrids) |

### 4.2 The three databases

RFC 4301 describes IPsec processing in terms of three conceptual databases. Implementations map them to their own structures (in Linux: XFRM policies and states).

| Database | Contents | Question it answers |
|---|---|---|
| **SPD** — Security Policy Database | Rules: selectors (source/destination addresses, protocol, ports) and an action: **PROTECT**, **BYPASS** or **DISCARD** | "Must this packet be protected, sent in the clear, or dropped?" |
| **SAD** — Security Association Database | The active SAs: keys, algorithms, SPI, sequence counters, lifetimes, mode | "Which keys and algorithms protect this packet?" |
| **PAD** — Peer Authorization Database | Which peers are allowed, how they authenticate, and which traffic selectors they may negotiate | "Is this peer allowed to ask for this?" |

**Outbound:** a packet is matched against the SPD. If the action is PROTECT, the matching SA in the SAD is used to encrypt it. If no SA exists yet, IKE is triggered to create one (an "acquire").

**Inbound:** an ESP or AH packet's **SPI** (and destination address) selects the SA in the SAD. After decryption, the inner packet is checked against the SPD to make sure it is traffic the SA is allowed to carry.

In Linux these are visible with `ip xfrm policy` (SPD) and `ip xfrm state` (SAD). The PAD corresponds to the IKE daemon's configuration (for example strongSwan's `swanctl.conf`).

---

## 5. Security associations (SAs)

A **security association** is a one-way agreement between two peers on how to protect traffic: algorithms, keys, mode, lifetime and sequence counters.

Key properties:

- **Unidirectional.** Protecting traffic both ways needs **two SAs**, one per direction. IKE always creates them in pairs.
- **Identified by the SPI.** The **Security Parameter Index** is a 32-bit value chosen by the **receiver** and carried in every ESP or AH packet. Together with the destination address and protocol (ESP or AH), it identifies the SA.
- **Per protocol.** An SA is either ESP or AH.
- **Lifetimes.** An SA expires after a time limit and, optionally, a byte or packet limit. Before it expires, a new SA is negotiated (**rekeying**) so traffic continues without interruption.
- **Sequence numbers.** The sender increments a counter for every packet. The receiver uses it for anti-replay protection.

IKE itself also uses SAs, so it is important to keep the two kinds apart:

| Term | IKEv2 name | IKEv1 name | Purpose |
|---|---|---|---|
| Control channel | **IKE SA** | ISAKMP SA, "Phase 1 SA" | Protects IKE messages; authenticates the peers. Bidirectional, identified by two 64-bit SPIs (initiator's and responder's) |
| Data channel | **CHILD SA** | IPsec SA, "Phase 2 SA" | Protects user traffic with ESP or AH. A pair of unidirectional SAs |

One IKE SA can manage many CHILD SAs, for example one per pair of subnets.

---

## 6. ESP — Encapsulating Security Payload

ESP (IP protocol **50**, RFC 4303) provides confidentiality, integrity, origin authentication and anti-replay. It is the protocol used for almost all IPsec traffic.

### 6.1 Packet format

```text
 0                   1                   2                   3
 0 1 2 3 4 5 6 7 8 9 0 1 2 3 4 5 6 7 8 9 0 1 2 3 4 5 6 7 8 9 0 1
+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+  ---
|               Security Parameters Index (SPI)                 |   ^ authenticated
+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+   |
|                      Sequence Number                          |   |
+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+ ---
|                    IV (if the cipher needs one)               |   ^ encrypted
~                    Payload Data (variable)                    ~   |
+               +-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+   |
|               |     Padding (0-255 bytes)                     |   |
+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+   |
|                               |  Pad Length   | Next Header   |   v
+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+ ---
~         Integrity Check Value (ICV), variable length          ~
+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+
```

| Field | Size | Purpose |
|---|---|---|
| **SPI** | 32 bits | Selects the SA at the receiver |
| **Sequence Number** | 32 bits (low half of a 64-bit counter with ESN) | Anti-replay; starts at 1, never wraps within one SA |
| **IV** | Depends on cipher (8 bytes for AES-GCM) | Makes identical plaintexts encrypt differently |
| **Payload Data** | Variable | The protected data: a whole IP packet (tunnel mode) or the transport-layer segment (transport mode) |
| **Padding** | 0–255 bytes | Aligns to the cipher block size; can also hide the true length |
| **Pad Length** | 8 bits | How much padding to remove |
| **Next Header** | 8 bits | What the payload is: **4** (IPv4) or **41** (IPv6) in tunnel mode; 6 (TCP), 17 (UDP), 1 (ICMP) in transport mode |
| **ICV** | Depends on algorithm (16 bytes for AES-GCM) | Integrity check over the ESP header, payload and trailer |

The SPI and sequence number are authenticated but **not encrypted**; the receiver needs them to find the SA and check for replays. Everything from the payload to the Next Header field is encrypted. The **outer IP header is not protected by ESP** at all, which is why ESP works through NAT (with UDP encapsulation, section 10).

### 6.2 Algorithms

ESP algorithm requirements are defined in RFC 8221. In practice:

| Use | Recommended | Avoid |
|---|---|---|
| AEAD (encryption + integrity) | **AES-GCM with a 16-byte ICV** (`aes128gcm16`, `aes256gcm16`), **ChaCha20-Poly1305** | AES-GCM with 8- or 12-byte ICVs |
| Encryption + separate integrity | AES-CBC + HMAC-SHA-256/384/512 | DES, 3DES, Blowfish |
| Integrity only | `null` encryption with HMAC-SHA-256 (ESP-NULL; useful in labs) | HMAC-MD5, HMAC-SHA-1 (deprecated) |

strongSwan 6.1 removed 3DES, SHA-1 and short-ICV AEAD modes from its default proposals; they can still be configured explicitly for legacy peers.

### 6.3 Anti-replay

The receiver keeps the highest sequence number seen and a **sliding window** (for example 32 or 64 packets) of recently received numbers. A packet is dropped if its number is older than the window or already marked as received. The check happens **after** integrity verification, so an attacker cannot forge sequence numbers. **Extended Sequence Numbers (ESN)** use a 64-bit counter (only the low 32 bits are sent) for high-throughput links where 2³² packets would otherwise force very frequent rekeying.

---

## 7. AH — Authentication Header

AH (IP protocol **51**, RFC 4302) provides integrity, origin authentication and anti-replay, but **no encryption**.

### 7.1 Packet format

```text
 0                   1                   2                   3
 0 1 2 3 4 5 6 7 8 9 0 1 2 3 4 5 6 7 8 9 0 1 2 3 4 5 6 7 8 9 0 1
+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+
| Next Header   |  Payload Len  |          RESERVED             |
+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+
|                 Security Parameters Index (SPI)               |
+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+
|                    Sequence Number Field                      |
+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+
|                                                               |
+                Integrity Check Value-ICV (variable)           |
|                                                               |
+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+-+
```

| Field | Purpose |
|---|---|
| Next Header | Protocol of what follows (4 for IPv4 in tunnel mode, 6/17/1 in transport mode) |
| Payload Len | Length of AH in 32-bit words, minus 2 |
| SPI, Sequence Number | As in ESP |
| ICV | Integrity check (for example HMAC-SHA-256, truncated to 128 bits) |

### 7.2 What AH covers, and why it breaks with NAT

AH's ICV covers the AH header, the payload **and the immutable fields of the outer IP header**, including the source and destination addresses. Mutable fields (DSCP/ECN, flags, fragment offset, TTL, header checksum) are set to zero for the calculation.

Because the addresses are protected, any device that changes them, such as a **NAT** router, makes the ICV invalid and the receiver drops the packet. **AH and NAT are fundamentally incompatible**, and there is no NAT-traversal mode for AH.

### 7.3 AH today

AH is rarely used now. ESP with integrity (or ESP-NULL, which authenticates without encrypting) covers almost every need, works through NAT, and is required by every implementation. RFC 8221 lists AH support as optional. You still need to understand AH for exams, legacy networks, some IPv6 designs and for comparing what each protocol protects.

### 7.4 ESP versus AH

| Aspect | ESP | AH |
|---|---|---|
| IP protocol | 50 | 51 |
| Confidentiality | Yes (or none with ESP-NULL) | No |
| Integrity and origin authentication | Yes, over the ESP header and payload | Yes, over the payload **and** immutable outer IP header fields |
| Protects outer IP addresses | No | Yes |
| Works through NAT | Yes, with UDP encapsulation | No |
| Typical use today | Almost everything | Rare; legacy and special cases |

---

## 8. Transport mode and tunnel mode

Each SA operates in one of two modes. The mode decides **what is protected** and **which IP header the network sees**.

### 8.1 Transport mode

The original IP header is kept. The ESP (or AH) header is inserted between the IP header and the transport-layer header.

```text
Original:        [ IP hdr (A→B) | TCP | Data ]

ESP transport:   [ IP hdr (A→B, proto 50) | ESP hdr | TCP | Data | ESP trailer | ICV ]
                                                    \_______ encrypted _______/
                                          \__________ authenticated _____________/

AH transport:    [ IP hdr (A→B, proto 51) | AH | TCP | Data ]
                   \______ authenticated (except mutable fields) ______/
```

- Used **between two hosts** that are themselves the endpoints of the communication (host-to-host), for example two servers, or to protect another tunnelling protocol such as **GRE or L2TP** between two routers.
- Lower overhead: no second IP header.
- The real source and destination addresses are visible to observers.

### 8.2 Tunnel mode

The whole original packet, including its IP header, is protected and placed inside a **new outer IP header** between the two security gateways.

```text
Original:      [ IP hdr (10.1.0.10→10.2.0.10) | TCP | Data ]

ESP tunnel:    [ New IP hdr (GW-A→GW-B, proto 50) | ESP hdr | IP hdr (10.1.0.10→10.2.0.10) | TCP | Data | ESP trailer | ICV ]
                                                           \____________ encrypted ____________________/
                                                 \______________ authenticated ____________________________/
```

- Used **between gateways** that protect traffic for networks behind them (site-to-site), and for **remote access** (the client is its own gateway, using a virtual IP inside the tunnel).
- Inner addresses are hidden; observers only see the two gateway addresses.
- Adds an extra IP header (20 bytes for IPv4).
- **Required** whenever an endpoint of the SA is not the source or destination of the traffic, which is the case for any gateway.

### 8.3 Choosing a mode

| Situation | Mode |
|---|---|
| Site-to-site between gateways | Tunnel |
| Remote-access client to gateway | Tunnel (with a virtual IP) |
| Host-to-host, both are the traffic endpoints | Transport (tunnel also works) |
| Protecting GRE, VXLAN or L2TP between two routers | Transport |

strongSwan negotiates tunnel mode by default; transport mode must be requested explicitly and is accepted only if both peers agree. A third mode, **BEET** (bound end-to-end tunnel), behaves like tunnel mode on the wire with transport-mode overhead; it is used in special cases such as HIP and is not covered further.

### 8.4 The four combinations

| | Transport | Tunnel |
|---|---|---|
| **ESP** | Encrypts the payload; original header visible | Encrypts the whole inner packet; only gateway addresses visible — **the normal VPN** |
| **AH** | Authenticates payload and original header; nothing encrypted | Authenticates the new outer header and inner packet; nothing encrypted |

Example 2 in this course captures all four on the wire.

---

## 9. IKE — Internet Key Exchange

SAs need matching keys and settings on both peers. Configuring them by hand (**manual keying**) does not scale and cannot rekey. **IKE** negotiates SAs automatically: it authenticates the peers, agrees on algorithms, runs Diffie-Hellman, derives keys, creates CHILD SAs, rekeys them, detects dead peers and deletes SAs.

IKE runs over **UDP 500** (and **4500** once NAT is detected). It is implemented in user space (for example strongSwan's `charon` daemon), which installs the resulting SAs and policies in the kernel.

There are two versions. **IKEv2** (RFC 7296) is the current standard and the default everywhere. **IKEv1** is obsolete but still found in older equipment and in many existing configurations, so you need to recognize it.

### 9.1 IKEv2 overview

IKEv2 is built from **request/response pairs called exchanges**. Every request is acknowledged, and the initiator retransmits until it receives a response, which makes the protocol reliable over UDP.

| Exchange | Purpose |
|---|---|
| **IKE_SA_INIT** | Negotiate IKE SA algorithms, exchange DH public values and nonces, detect NAT. Unencrypted. |
| **IKE_AUTH** | Authenticate both peers, exchange identities, create the **first CHILD SA**. Encrypted. |
| **CREATE_CHILD_SA** | Create additional CHILD SAs, **rekey** CHILD SAs, or rekey the IKE SA. |
| **INFORMATIONAL** | Delete SAs, report errors, **liveness checks** (dead peer detection), configuration updates. |
| IKE_INTERMEDIATE (RFC 9242) | Optional exchanges between IKE_SA_INIT and IKE_AUTH, used for additional (post-quantum) key exchanges. |

A tunnel is up after **four messages** (two exchanges):

```text
Initiator                                   Responder
---------                                   ---------
IKE_SA_INIT request:  HDR, SAi1, KEi, Ni, [N(NAT_DETECTION_*)]  -->
                  <--  IKE_SA_INIT response: HDR, SAr1, KEr, Nr, [CERTREQ], [N(NAT_DETECTION_*)]

        (both sides now compute the DH secret and the IKE SA keys)

IKE_AUTH request:  HDR, SK{ IDi, [CERT], [CERTREQ], [IDr], AUTH, SAi2, TSi, TSr }  -->
                  <--  IKE_AUTH response: HDR, SK{ IDr, [CERT], AUTH, SAr2, TSi, TSr }

        (IKE SA authenticated; first CHILD SA pair installed)
```

| Payload | Meaning |
|---|---|
| HDR | IKE header: initiator and responder SPIs (64 bits each), version, exchange type, flags, **message ID** |
| SA (SAi1/SAr1) | Proposed and chosen algorithms for the IKE SA; SAi2/SAr2 for the CHILD SA |
| KE | Diffie-Hellman public value |
| Ni, Nr | Nonces (random values) |
| N | Notify payload (status or error) |
| SK{ … } | Encrypted and integrity-protected payloads |
| IDi, IDr | Identities (IP address, FQDN, email, distinguished name) |
| CERT, CERTREQ | Certificate and request for a certificate from a given CA |
| AUTH | Proof of identity: a signature or a PSK-based MAC over the first message, the peer's nonce and the identity |
| TSi, TSr | **Traffic selectors**: which traffic the CHILD SA will carry (section 12) |

### 9.2 Step by step

1. **IKE_SA_INIT.** The initiator proposes algorithm sets (encryption, integrity or PRF, DH group) and **guesses** a DH group, sending its KE payload for that group. If the responder prefers a different group from the proposal, it replies with **INVALID_KE_PAYLOAD** naming the group it wants, and the initiator restarts with that group. Both sides include NAT detection hashes of their addresses and ports.
2. **Key derivation.** Each side computes the DH shared secret and derives:
   `SKEYSEED = prf(Ni | Nr, g^ir)` and then
   `{SK_d, SK_ai, SK_ar, SK_ei, SK_er, SK_pi, SK_pr} = prf+(SKEYSEED, Ni | Nr | SPIi | SPIr)`.
   SK_e and SK_a protect IKE messages in each direction, SK_p is used in the AUTH calculation, and **SK_d derives the CHILD SA keys**.
3. **IKE_AUTH.** Everything is encrypted. Each side sends its identity and an AUTH payload: a signature with its private key (certificate authentication) or a MAC computed with the pre-shared key. The AUTH value covers the first message the peer sent, so a man-in-the-middle who altered IKE_SA_INIT is detected. The initiator also proposes the first CHILD SA (SAi2) and the traffic selectors.
4. **First CHILD SA.** The responder chooses a proposal, may **narrow** the traffic selectors, and both sides derive the ESP keys: `KEYMAT = prf+(SK_d, Ni | Nr)`. The daemon installs the SAs and policies in the kernel. **The first CHILD SA has no separate DH exchange** — it uses keying material from the IKE SA.

### 9.3 Authentication methods

| Method | How it works | Typical use |
|---|---|---|
| **Pre-shared key (PSK)** | Both sides know the same secret; AUTH is a MAC keyed with it | Simple site-to-site, cloud VPNs. Use long random keys; one key per peer pair |
| **Certificates (public key signatures)** | Each side signs with its private key and sends its certificate; the peer validates it against a trusted CA | Larger deployments, remote access servers |
| **EAP** (IKEv2 only) | The client authenticates with an EAP method (for example EAP-MSCHAPv2 with username and password, EAP-TLS, or via RADIUS); the **server still authenticates with a certificate** | Remote access with user credentials |

The two directions can use different methods, which is exactly what EAP-based remote access does: the gateway proves itself with a certificate, the user with a password.

### 9.4 CHILD SAs, rekeying and PFS

**CREATE_CHILD_SA** has three uses:

| Use | Payloads | Notes |
|---|---|---|
| New CHILD SA | SA, Ni, [KEi], TSi, TSr | E.g. an additional pair of subnets |
| **Rekey a CHILD SA** | N(REKEY_SA), SA, Ni, [KEi], TSi, TSr | New SAs replace the old ones; traffic switches without loss |
| Rekey the IKE SA | SA, Ni, KEi | Always includes a new DH exchange |

The optional **KE payload** in CHILD SA creation is **PFS**: with it, the new CHILD SA's keys come from a fresh DH exchange. Without it, they are derived from SK_d only. In strongSwan, adding a DH group to the ESP proposal (for example `aes256gcm16-ecp384`) enables PFS for rekeyed and additional CHILD SAs.

**Lifetimes and rekeying.** Typical defaults: IKE SA rekey every few hours (strongSwan: 4 hours), CHILD SA rekey every hour, plus byte and packet limits. Rekeying starts before the hard lifetime expires, with some randomization so that both peers do not rekey at the same moment. **Reauthentication** is different from rekeying: it creates a completely new IKE SA including a fresh authentication, which can briefly interrupt traffic.

### 9.5 Dead peer detection, deletion and errors

- **Liveness checks (DPD).** If nothing has been received from the peer for a configured interval, a side sends an empty INFORMATIONAL request. If retransmissions get no response, the peer is declared dead and the configured action runs: clear the SAs, install a trap to renegotiate on demand, or restart immediately.
- **Delete.** SAs are deleted with a Delete payload in an INFORMATIONAL exchange.
- **Error notifications** are the first thing to look for when a tunnel fails:

| Notify | Meaning | Typical cause |
|---|---|---|
| **NO_PROPOSAL_CHOSEN** | No proposal acceptable | Algorithm or DH group mismatch (IKE or CHILD) |
| **INVALID_KE_PAYLOAD** | Wrong DH group guessed | Normal once; persistent if groups do not overlap |
| **AUTHENTICATION_FAILED** | Authentication rejected | Wrong PSK, wrong identity, untrusted or expired certificate |
| **TS_UNACCEPTABLE** | Traffic selectors not allowed | Subnet mismatch between peers |
| SINGLE_PAIR_REQUIRED | Responder only accepts exactly one pair of selectors | Narrowing limits on the peer |
| INVALID_SYNTAX | Malformed message | Interoperability bug |
| CHILD_SA_NOT_FOUND | Referenced CHILD SA unknown | Rekey collision or stale state |
| COOKIE | Responder demands a cookie before committing state | DoS protection under load |

### 9.6 Protection against denial of service

IKE_SA_INIT is unauthenticated and costs the responder a DH computation. Under load, a responder can reply with a **COOKIE** notify; the initiator must repeat its request including the cookie, proving it can receive packets at its claimed address before the responder spends CPU.

### 9.7 MOBIKE

**MOBIKE** (RFC 4555) lets a remote-access client keep its IKE SA and CHILD SAs when its IP address changes, for example moving from Wi-Fi to a mobile network. The client signals the new address with an INFORMATIONAL exchange instead of reconnecting.

---

## 10. NAT traversal (NAT-T)

### 10.1 The problem

Most remote users and many branches sit behind NAT. ESP has no ports, so a NAT device that translates many hosts onto one public address cannot tell whose ESP packets are whose; many simply drop it. AH breaks completely because the addresses are authenticated.

### 10.2 The solution

1. **Detection.** In IKE_SA_INIT each side sends **NAT_DETECTION_SOURCE_IP** and **NAT_DETECTION_DESTINATION_IP** notifies containing hashes of the IP addresses and ports it believes it is using. The receiver compares them with the addresses actually seen. A mismatch means a NAT is in the path, and which side it is on.
2. **Port switch.** If NAT is detected, the initiator moves IKE from UDP 500 to **UDP 4500** from the IKE_AUTH exchange onwards.
3. **UDP encapsulation of ESP** (RFC 3948). ESP packets are sent inside UDP datagrams on port 4500, so the NAT can track them like any UDP flow. To tell IKE and ESP apart on the same port, IKE messages on 4500 begin with four zero bytes (the **non-ESP marker**); ESP packets begin with the SPI, which is never zero.
4. **Keepalives.** The side behind NAT sends a one-byte keepalive every 20 seconds or so to keep the NAT mapping open.

```text
[ IP hdr | UDP (src 4500 → dst 4500) | ESP hdr | encrypted payload | ICV ]
```

This adds 8 bytes of overhead. Implementations can be told to force encapsulation even without NAT (strongSwan `encap = yes`), which is useful when a firewall in the path allows UDP but not ESP.

IKEv1 supports NAT traversal through an extension (RFC 3947, NAT-D payloads); IKEv2 has it built in.

### 10.3 When UDP is blocked

Some networks block all UDP except DNS. RFC 9329 defines **IKE and ESP over TCP**, often on port 4500 or 443. It is a fallback, because carrying TCP traffic inside a TCP connection performs poorly under packet loss.

---

## 11. IKEv1 in depth

IKEv1 splits the work into two phases.

### 11.1 Phase 1: the ISAKMP SA

Phase 1 authenticates the peers and creates a protected channel. It has two variants.

**Main Mode — six messages:**

| Messages | Content | Protection |
|---|---|---|
| 1–2 | SA proposals (encryption, hash, DH group, authentication method, lifetime) | Clear text |
| 3–4 | DH public values (KE), nonces, NAT-D payloads | Clear text |
| 5–6 | Identities and authentication (hash or signature) | **Encrypted** |

Identities are protected. With **PSK authentication, Main Mode must select the key before the identity is known**, so the PSK is effectively bound to the peer's **IP address** — a limitation for peers with dynamic addresses.

**Aggressive Mode — three messages:**

| Message | Content |
|---|---|
| 1 | SA proposal, KE, nonce, **identity** |
| 2 | Responder's proposal, KE, nonce, identity, **authentication hash** |
| 3 | Initiator's authentication hash |

Faster and works with dynamic addresses, but **identities are sent in clear**, and with PSK the responder's hash in message 2 can be captured and attacked **offline** to recover a weak pre-shared key. Aggressive Mode with PSK is considered insecure.

### 11.2 Phase 2: Quick Mode — three messages

Quick Mode runs under the protection of the ISAKMP SA and creates a **pair of IPsec SAs**:

1. HASH, SA proposal, nonce, [KE for PFS], [IDci, IDcr — the traffic selectors, called **proxy IDs**]
2. HASH, chosen SA, nonce, [KE], [IDci, IDcr]
3. HASH (acknowledgement)

### 11.3 Optional extensions

IKEv1 needed many add-ons, each implemented differently by vendors:

- **XAUTH** — extended user authentication for remote access (a username and password after Phase 1)
- **Mode Config** — pushing virtual IP addresses and DNS servers to clients
- **DPD** — dead peer detection (RFC 3706)
- **NAT-T** — RFC 3947 and 3948

### 11.4 IKEv1 versus IKEv2

| Aspect | IKEv1 | IKEv2 |
|---|---|---|
| Messages to first tunnel | 9 (Main Mode + Quick Mode) or 6 (Aggressive + Quick) | **4** |
| Reliability | Weak; no consistent acknowledgements | Every request acknowledged and retransmitted |
| Authentication | PSK, signatures, public-key encryption; XAUTH extension | PSK, signatures, **EAP** built in; asymmetric methods |
| NAT traversal | Extension | Built in |
| Dead peer detection | Extension | Built in (liveness checks) |
| Remote access configuration | Mode Config extension | Configuration payloads built in |
| Traffic selectors | One pair of proxy IDs per SA, must match exactly | Multiple selectors, **narrowing** |
| Mobility | No | MOBIKE |
| DoS protection | Limited | Cookies |
| Post-quantum hybrids | No | Yes (RFC 9370) |
| Status | Obsolete. strongSwan 6.1 (September 2026) disables it by default at build time and plans to remove it | Current standard |

**Rule of thumb:** use IKEv2 everywhere. Use IKEv1 only to interoperate with equipment that cannot do IKEv2, and never Aggressive Mode with a PSK.

---

## 12. Traffic selectors, policy-based and route-based VPNs

### 12.1 Traffic selectors

A **traffic selector (TS)** describes the traffic a CHILD SA carries: address ranges, IP protocol and port ranges. TSi describes the initiator's side, TSr the responder's. For a site-to-site VPN between 10.1.0.0/24 and 10.2.0.0/24, the initiator proposes TSi = 10.1.0.0/24 and TSr = 10.2.0.0/24.

In IKEv2 the responder may **narrow** the selectors to a subset it is willing to accept. If there is no acceptable overlap, it returns TS_UNACCEPTABLE. In IKEv1, proxy IDs had to match exactly on both sides — the classic cause of "Phase 2 fails" between different vendors.

### 12.2 Policy-based VPNs

In a **policy-based VPN**, the traffic selectors become **policies** in the kernel's SPD. Any packet matching 10.1.0.0/24 → 10.2.0.0/24 is encrypted, regardless of the routing table.

- **Simple** to set up for a few fixed subnets.
- Adding a subnet means **renegotiating** selectors (or adding CHILD SAs) on both sides.
- Many subnets on each side can produce many SAs (for example 3 × 3 = 9 pairs on equipment that needs one SA per pair).
- **No interface** to attach routing protocols, firewall zones or monitoring to.

### 12.3 Route-based VPNs

In a **route-based VPN**, the tunnel is represented by a **virtual interface** (Linux XFRM interface or VTI, Cisco tunnel interface, Juniper st0, AWS and Azure tunnels). The selectors are usually wide — `0.0.0.0/0` to `0.0.0.0/0` — and the **routing table** decides what goes into the tunnel.

- Adding a subnet means **adding a route**, not renegotiating.
- **Dynamic routing** (BGP, OSPF) can run over the tunnel interface, giving automatic failover between tunnels. AWS Site-to-Site VPN, for example, provides **two tunnels** per connection and recommends BGP so traffic fails over when one tunnel goes down.
- Firewall rules, QoS and monitoring can refer to the interface.
- Requires each tunnel interface to be bound to its SAs — in Linux by an **interface ID** (`if_id`) on the SAs and policies.

| Aspect | Policy-based | Route-based |
|---|---|---|
| What decides "encrypt this" | Policy (traffic selectors) | Routing table |
| Tunnel interface | No | Yes |
| Adding a subnet | Change selectors on both sides | Add a route (or let BGP advertise it) |
| Dynamic routing and failover | Difficult | Natural |
| Typical use | Small, static site-to-site; remote access | Cloud VPNs, SD-WAN, SSE site tunnels, anything with redundancy |

---

## 13. Overhead, MTU and MSS

IPsec adds bytes to every packet. For an IPv4 tunnel-mode ESP packet with AES-GCM:

| Part | Bytes |
|---|---|
| New outer IP header | 20 |
| ESP header (SPI + sequence) | 8 |
| IV | 8 |
| Padding + Pad Length + Next Header | 2–5 |
| ICV | 16 |
| **Total** | **about 54–57** |
| + UDP encapsulation when NAT-T is active | +8 |

With a 1500-byte path, the largest inner packet is therefore around **1438 bytes** (about 1430 with NAT-T, less with CBC ciphers or IPv6).

Fixes for MTU problems:

- **Path MTU Discovery (PMTUD):** the gateway returns ICMP "fragmentation needed" to senders, which then send smaller packets. It fails silently if ICMP is blocked — the classic **PMTU black hole**: small packets (pings, SSH logins) work, large transfers hang.
- **TCP MSS clamping:** the gateway rewrites the Maximum Segment Size in TCP SYN packets (for example to 1360) so TCP never sends segments that would be too large. This is the standard fix on VPN gateways.
- **Lower MTU on the tunnel interface** in route-based VPNs.
- **IP-TFS** (RFC 9347, supported in strongSwan 6.0.2+) aggregates and fragments inner packets inside ESP to send fixed-size packets, which also hides traffic patterns.

---

## 14. VPN designs

### 14.1 Site-to-site

Two or more security gateways connect networks. Common topologies:

| Topology | Description | Trade-offs |
|---|---|---|
| **Point-to-point** | Two sites, one tunnel | Simplest |
| **Hub-and-spoke** | Branches tunnel to a central hub; branch-to-branch traffic goes through the hub | Easy to manage; hub is a bottleneck and single point of failure unless duplicated |
| **Full mesh** | Every site tunnels to every other site | Best paths; n·(n−1)/2 tunnels |
| **Dynamic mesh** | Spokes build direct tunnels on demand (for example Cisco DMVPN, SD-WAN overlays) | Scales, but vendor-specific |
| **Redundant pairs** | Two tunnels to two gateways or two clouds PoPs, with BGP or health checks | Standard for production and for SSE |

### 14.2 Remote access

A client (laptop or phone) builds a tunnel-mode connection to a VPN gateway:

- The client authenticates with a **certificate** or with **EAP** (username/password, possibly via RADIUS and MFA). The gateway always authenticates with a certificate.
- The gateway assigns a **virtual IP** from an address pool and pushes DNS servers through **configuration payloads** (IKEv2 CP).
- **Split tunnelling:** only corporate subnets go through the tunnel. **Full tunnelling:** all traffic, including internet traffic, goes through the gateway for inspection.
- **MOBIKE** keeps the connection when the client changes networks.

IKEv2 remote access is built into all major operating systems. Many organizations are replacing broad remote-access VPNs with **ZTNA**, which grants access per application instead of per network (see section 15).

### 14.3 VPN technologies compared

| | IPsec (IKEv2) | TLS/SSL VPN | WireGuard |
|---|---|---|---|
| Layer | IP (kernel) | Usually TLS over TCP or DTLS | IP over UDP (kernel) |
| Standard | IETF, multi-vendor | Vendor-specific clients | Single protocol, fixed crypto |
| Negotiation | Flexible algorithm negotiation | TLS negotiation | None; fixed modern algorithms |
| Firewall traversal | Needs UDP 500/4500 or ESP | Works almost anywhere (TCP 443) | Needs one UDP port |
| Site-to-site interoperability | Excellent | Poor | Good, but less common in commercial equipment |
| Typical use | Site-to-site, cloud, SD-WAN, SSE tunnels, remote access | Remote access | Modern remote access, mesh overlays |

---

## 15. IPsec in SSE and SASE architectures

**Secure Access Service Edge (SASE)** combines networking (SD-WAN) and security services delivered from the cloud; **Security Service Edge (SSE)** is the security part: secure web gateway (SWG), cloud access security broker (CASB), zero-trust network access (ZTNA), firewall as a service (FWaaS) and data loss prevention (DLP).

Traffic must reach the SSE cloud. There are four common on-ramps:

1. **Endpoint agent** — software on the device tunnels selected traffic to the nearest point of presence (PoP).
2. **Agentless browser access** — users reach private applications through a browser.
3. **Site tunnels — IPsec or GRE.** A branch firewall, router or SD-WAN appliance builds tunnels to the SSE cloud and sends all or selected site traffic. This protects every device at the site, including printers, cameras and other IoT devices that cannot run an agent. Many SD-WAN products (for example from Cisco, Fortinet, Palo Alto Networks or VMware) can build these tunnels to one or more SSE clouds automatically, and SSE providers (for example Zscaler, Netskope or Cloudflare) publish IPsec parameters for generic routers and firewalls.
4. **Application connectors** — lightweight software near private applications that dials out to the SSE cloud, so no inbound firewall rules are needed.

The IPsec concepts in this course map directly onto SSE site tunnels:

| SSE design element | IPsec concept |
|---|---|
| Tunnels to two PoPs for redundancy | Two route-based tunnels, failover by DPD, health checks or BGP |
| "Send all internet traffic to the cloud" | Wide traffic selectors (0.0.0.0/0) or a default route over the tunnel |
| Branch behind a carrier NAT | NAT-T on UDP 4500 |
| Tunnel authentication | PSK per site or certificates; IKEv2 |
| Throughput and latency | Choice of AEAD cipher, MTU/MSS tuning, hardware offload |
| GRE vs IPsec tunnels | GRE is lightweight but unencrypted; IPsec encrypts across the internet. GRE over IPsec (transport mode) combines GRE's flexibility with encryption |

For an engineer operating such a platform, IPsec shows up in daily work: tunnel health monitoring, failover behaviour during PoP maintenance, MTU problems reported as "some websites do not load", proposal mismatches with customers' equipment, and capacity planning for tunnel termination.

---

## 16. Troubleshooting method

Work from the bottom up:

| Step | Check | Typical tools |
|---|---|---|
| 1 | **Reachability** between gateway public addresses | `ping`, `traceroute`; firewall rules for UDP 500/4500, ESP |
| 2 | **IKE packets** arrive on both sides | `tcpdump -n udp port 500 or udp port 4500` |
| 3 | **IKE SA** comes up | Daemon logs; look for NO_PROPOSAL_CHOSEN, AUTHENTICATION_FAILED, INVALID_KE_PAYLOAD |
| 4 | **CHILD SA** comes up | TS_UNACCEPTABLE, NO_PROPOSAL_CHOSEN in the CHILD proposal |
| 5 | **Kernel state** matches | `ip xfrm state`, `ip xfrm policy`; counters with `ip -s xfrm state` |
| 6 | **Traffic** is sent into the tunnel | Routing (route-based), policies (policy-based), NAT rules excluding VPN traffic |
| 7 | **Return traffic** comes back the same way | Asymmetric routing, missing routes on the far side |
| 8 | **Large packets** work | PMTU, MSS clamping, `ping -M do -s <size>` |

Common causes, by symptom:

| Symptom | Likely cause |
|---|---|
| No response to IKE_SA_INIT | Firewall, wrong peer address, peer not configured |
| NO_PROPOSAL_CHOSEN | Algorithms or DH group differ |
| AUTHENTICATION_FAILED | PSK mismatch, identity mismatch, certificate trust or validity |
| IKE up, CHILD fails with TS_UNACCEPTABLE | Subnets differ between peers |
| Tunnel up, no traffic | Missing route, NAT applied before IPsec, firewall on the inside, return route missing |
| Tunnel flaps every hour | Rekey failure; lifetimes or PFS settings differ |
| Small packets work, large hang | MTU / PMTU black hole |
| Works for a while after NAT | NAT mapping times out; keepalives disabled |

---

## 17. Operating IPsec in Linux and strongSwan

- The **kernel** (XFRM framework) does the per-packet work: it holds policies (`ip xfrm policy`) and states (`ip xfrm state`), encrypts and decrypts.
- The **IKE daemon** (strongSwan `charon`) negotiates SAs and installs them through netlink.
- **swanctl** is strongSwan's command-line tool. It loads configuration from `swanctl.conf` (connections, secrets, pools) and shows state: `swanctl --list-conns`, `--list-sas`, `--initiate`, `--terminate`, `--load-all`.
- **XFRM interfaces** (`ip link add ipsec0 type xfrm if_id 42`) implement route-based VPNs; strongSwan binds SAs to them with `if_id_in` / `if_id_out`.
- **Updown scripts** run when a CHILD SA goes up or down, to add routes, firewall rules or notifications.

A minimal strongSwan site-to-site configuration reads naturally once the concepts are clear:

```text
connections {
  site-a-to-b {
    version = 2                                   # IKEv2
    local_addrs  = 198.51.100.10
    remote_addrs = 198.51.100.20
    proposals = aes256gcm16-prfsha384-ecp384      # IKE SA: AEAD, PRF, DH group
    local  { auth = psk  id = gw-a }
    remote { auth = psk  id = gw-b }
    children {
      lan-to-lan {
        local_ts  = 10.1.0.0/24                   # traffic selectors
        remote_ts = 10.2.0.0/24
        esp_proposals = aes256gcm16-ecp384        # CHILD SA + PFS
        mode = tunnel
        start_action = start
      }
    }
  }
}
```

---

## 18. Best practices

1. **Use IKEv2.** Keep IKEv1 only for legacy interoperability, and never use Aggressive Mode with a PSK.
2. **Use AEAD ciphers** (AES-GCM-16 or ChaCha20-Poly1305) and strong DH groups (ecp256/ecp384, x25519, modp2048 minimum). Remove DES, 3DES, MD5, SHA-1 and DH groups 1, 2 and 5.
3. **Enable PFS** for CHILD SAs.
4. **Plan for post-quantum** with hybrid key exchanges (ML-KEM) where both peers support them.
5. **Prefer certificates** for many peers; if you use PSKs, make them long and random and unique per peer pair.
6. **Prefer route-based VPNs** when you need redundancy, dynamic routing or many subnets.
7. **Clamp TCP MSS** on gateways and do not block ICMP "fragmentation needed".
8. **Enable DPD** and decide what should happen when a peer disappears.
9. **Use ESP, not AH**, unless there is a specific requirement.
10. **Monitor** tunnel state, rekey failures and traffic counters, not just whether the IKE SA exists.
11. **Document both sides**: algorithms, lifetimes, selectors, identities. Most outages between different vendors are mismatches.

---

## 19. Glossary

| Term | Definition |
|---|---|
| **AEAD** | Authenticated encryption with associated data; encrypts and authenticates together (AES-GCM, ChaCha20-Poly1305) |
| **AH** | Authentication Header, IP protocol 51; integrity and origin authentication without encryption |
| **Anti-replay window** | Receiver's record of recent sequence numbers, used to drop duplicates and old packets |
| **CHILD SA** | IKEv2 term for the pair of ESP or AH SAs that carry user traffic |
| **Cookie** | IKEv2 notify a responder uses to verify an initiator's address before doing expensive work |
| **DH group** | A Diffie-Hellman variant with defined parameters (modp2048, ecp384, x25519) |
| **DPD** | Dead peer detection; liveness checks that detect an unreachable peer |
| **EAP** | Extensible Authentication Protocol; used in IKEv2 for user authentication |
| **ESN** | Extended Sequence Numbers; 64-bit counters for high-throughput SAs |
| **ESP** | Encapsulating Security Payload, IP protocol 50; confidentiality, integrity and anti-replay |
| **ICV** | Integrity Check Value; the MAC at the end of an ESP or AH packet |
| **IKE** | Internet Key Exchange; negotiates and manages SAs |
| **IKE SA** | The authenticated, encrypted control channel between two IKE peers |
| **IKE_AUTH** | Second IKEv2 exchange: authentication and the first CHILD SA |
| **IKE_SA_INIT** | First IKEv2 exchange: algorithms, DH, nonces, NAT detection |
| **Main Mode / Aggressive Mode** | The six-message and three-message variants of IKEv1 Phase 1 |
| **ML-KEM** | Post-quantum key encapsulation mechanism standardized in FIPS 203 |
| **MOBIKE** | IKEv2 extension that lets clients change IP addresses without reconnecting |
| **MSS clamping** | Rewriting the TCP Maximum Segment Size to avoid oversized packets |
| **NAT-T** | NAT traversal; detects NAT and carries ESP in UDP 4500 |
| **Narrowing** | An IKEv2 responder accepting only a subset of the proposed traffic selectors |
| **PAD** | Peer Authorization Database; which peers are allowed and how they authenticate |
| **PFS** | Perfect forward secrecy; fresh DH for each key so past traffic stays safe |
| **Proposal** | A set of algorithms offered or accepted for an SA |
| **PSK** | Pre-shared key |
| **Quick Mode** | IKEv1 Phase 2 exchange that creates IPsec SAs |
| **Rekeying** | Replacing an SA with a new one before it expires |
| **Route-based VPN** | A VPN where a tunnel interface and the routing table decide what is encrypted |
| **Policy-based VPN** | A VPN where traffic selectors installed as policies decide what is encrypted |
| **SA** | Security Association; a one-way set of keys, algorithms and parameters |
| **SAD** | Security Association Database |
| **SPD** | Security Policy Database |
| **SPI** | Security Parameter Index; 32-bit identifier of an SA, chosen by the receiver |
| **SSE / SASE** | Security Service Edge / Secure Access Service Edge |
| **Traffic selector** | Address, protocol and port ranges that a CHILD SA carries |
| **Transport mode** | Mode that protects the payload and keeps the original IP header |
| **Tunnel mode** | Mode that protects the whole original packet inside a new IP header |
| **Virtual IP** | Address assigned to a remote-access client inside the tunnel |
| **XFRM** | The Linux kernel framework that implements IPsec |
| **XFRM interface** | Linux virtual interface used for route-based IPsec |

---

## 20. Key facts

1. ESP is IP protocol 50; AH is IP protocol 51; IKE uses UDP 500, and UDP 4500 after NAT is detected.
2. ESP provides confidentiality, integrity, origin authentication and anti-replay; AH provides everything except confidentiality.
3. AH authenticates the outer IP addresses, so it cannot pass through NAT; ESP can, using UDP encapsulation on port 4500.
4. A security association is one-way; protecting both directions needs a pair of SAs.
5. The SPI is a 32-bit value chosen by the receiver that identifies the SA in every ESP or AH packet.
6. Transport mode keeps the original IP header and suits host-to-host traffic; tunnel mode wraps the whole packet in a new header and is used between gateways.
7. The SPD decides whether to protect, bypass or discard a packet; the SAD holds the keys of active SAs; the PAD says which peers may connect.
8. IKEv2 brings up an IKE SA and the first CHILD SA in four messages: IKE_SA_INIT and IKE_AUTH.
9. IKE_SA_INIT is unencrypted and carries proposals, Diffie-Hellman values, nonces and NAT detection; IKE_AUTH is encrypted and carries identities, authentication and traffic selectors.
10. CREATE_CHILD_SA creates additional CHILD SAs and rekeys CHILD and IKE SAs; INFORMATIONAL carries deletes, errors and liveness checks.
11. The first CHILD SA uses keys derived from the IKE SA; PFS adds a fresh Diffie-Hellman exchange when CHILD SAs are created or rekeyed.
12. IKEv1 Phase 1 uses Main Mode (six messages, identities protected) or Aggressive Mode (three messages, identities in clear); Phase 2 Quick Mode uses three messages.
13. Aggressive Mode with a pre-shared key exposes material that can be cracked offline, so it should not be used.
14. strongSwan 6.1 disables IKEv1 by default and plans to remove it; IKEv2 is the standard.
15. NO_PROPOSAL_CHOSEN means an algorithm mismatch, AUTHENTICATION_FAILED a credentials or identity problem, TS_UNACCEPTABLE a subnet mismatch.
16. Policy-based VPNs encrypt based on traffic selectors; route-based VPNs use a tunnel interface and the routing table, which allows BGP and failover.
17. Tunnel-mode ESP with AES-GCM adds about 54–57 bytes per packet, plus 8 bytes with NAT-T; MSS clamping prevents the resulting MTU problems.
18. AES-GCM with a 16-byte ICV and ChaCha20-Poly1305 are the recommended ESP algorithms; 3DES, MD5 and SHA-1 are deprecated.
19. Hybrid post-quantum key exchange in IKEv2 combines a classic exchange with ML-KEM using RFC 9370.
20. SSE and SASE platforms use IPsec (or GRE) site tunnels from branches and SD-WAN appliances, usually to two points of presence for redundancy.
