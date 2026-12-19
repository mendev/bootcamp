# Module 4 — Worked Examples

Eight complete scenarios. Each one has a goal, the configuration files, the run steps, verification and a short discussion. Everything runs in the local lab; nothing costs money.

| # | Example | Nodes | Concepts |
|---|---|---|---|
| 1 | Production-style site-to-site | gw-a, gw-b | IKEv2, PSK, PFS, DPD, trap, a VPN parameter sheet |
| 2 | Inside the packet: ESP vs AH, tunnel vs transport | gw-a, gw-b | Header formats, overhead, ESP-NULL, decryption in Wireshark |
| 3 | IKEv2 message by message | gw-a, gw-b | IKE_SA_INIT, IKE_AUTH, INVALID_KE_PAYLOAD, CREATE_CHILD_SA, PFS, delete |
| 4 | IKEv1: Main Mode, Aggressive Mode, Quick Mode | gw-a, gw-b | Phase 1/2, identity protection, why Aggressive Mode + PSK is unsafe |
| 5 | NAT traversal | gw-c, nat-r, gw-b | NAT detection, UDP 4500, keepalives |
| 6 | Route-based VPN with XFRM interfaces | gw-a, gw-b | if_id, wide selectors, adding a subnet with a route |
| 7 | Remote access with certificates and virtual IPs | rw, gw-b | PKI, configuration payloads, split tunnel |
| 8 | Crypto hardening and post-quantum | gw-a, gw-b, gw-c | NO_PROPOSAL_CHOSEN, modern proposals, ML-KEM hybrid |

Each example lives in its own folder under `examples/`; `bin/use <folder>` activates it. All PSKs here are lab values.

---

## Example 1 — Production-style site-to-site

### Goal

Connect site A (10.1.0.0/24) and site B (10.2.0.0/24) the way you would in production: explicit modern proposals, PFS, dead peer detection, a defined behaviour on failure, and a parameter sheet that both sides sign off.

### The parameter sheet

Before configuring anything, the two sides agree on these values. In real projects this sheet (or its equivalent from a cloud provider) is exchanged between teams or companies.

| Parameter | Value |
|---|---|
| IKE version | IKEv2 |
| Peer addresses | 198.51.100.10 (A) ↔ 198.51.100.20 (B) |
| Identities | `gw-a.lab.test` ↔ `gw-b.lab.test` (FQDN) |
| Authentication | PSK, unique for this pair |
| IKE proposal | AES-256-GCM-16, PRF HMAC-SHA-384, DH ecp384 |
| IKE lifetime (rekey) | 4 hours |
| ESP proposal | AES-256-GCM-16, PFS ecp384 |
| CHILD lifetime (rekey) | 1 hour |
| Mode | Tunnel |
| Traffic selectors | 10.1.0.0/24 ↔ 10.2.0.0/24 |
| DPD | 10 s, restart on failure |
| Initiator | A actively; B on demand |

### Configuration

`examples/ex1/gw-a.conf`

```text
connections {
  site-a-b {
    version = 2
    local_addrs  = 198.51.100.10
    remote_addrs = 198.51.100.20
    proposals = aes256gcm16-prfsha384-ecp384
    rekey_time = 4h
    dpd_delay = 10s
    local {
      auth = psk
      id = gw-a.lab.test
    }
    remote {
      auth = psk
      id = gw-b.lab.test
    }
    children {
      a-to-b {
        local_ts  = 10.1.0.0/24
        remote_ts = 10.2.0.0/24
        esp_proposals = aes256gcm16-ecp384
        rekey_time = 1h
        dpd_action = restart
        start_action = start
      }
    }
  }
}

secrets {
  ike-site-a-b {
    id-a = gw-a.lab.test
    id-b = gw-b.lab.test
    secret = "lab-only-psk-site-a-b-6f1c9e"
  }
}
```

`examples/ex1/gw-b.conf`

```text
connections {
  site-b-a {
    version = 2
    local_addrs  = 198.51.100.20
    remote_addrs = 198.51.100.10
    proposals = aes256gcm16-prfsha384-ecp384
    rekey_time = 4h
    dpd_delay = 10s
    local {
      auth = psk
      id = gw-b.lab.test
    }
    remote {
      auth = psk
      id = gw-a.lab.test
    }
    children {
      b-to-a {
        local_ts  = 10.2.0.0/24
        remote_ts = 10.1.0.0/24
        esp_proposals = aes256gcm16-ecp384
        rekey_time = 1h
        dpd_action = trap
        start_action = trap
      }
    }
  }
}

secrets {
  ike-site-a-b {
    id-a = gw-a.lab.test
    id-b = gw-b.lab.test
    secret = "lab-only-psk-site-a-b-6f1c9e"
  }
}
```

### Run

```bash
mkdir -p examples/ex1     # create the two files
bin/use ex1
dce gw-a swanctl --list-sas
dce gw-b swanctl --list-pols       # the trap policy on B
dce host-a ping -c3 10.2.0.10
dce host-b ping -c3 10.1.0.10
```

### Verify against the parameter sheet

```bash
dce gw-a swanctl --list-sas | grep -E 'IKEv2|AES_GCM|TUNNEL|local|remote|rekeying'
dce gw-a ip xfrm state | grep -E 'proto|aead|replay-window'
dce gw-a ip xfrm policy | grep -E '^src|dir'
```

Tick every row of the sheet: version, addresses, identities, algorithms (`AES_GCM_16-256/PRF_HMAC_SHA2_384/ECP_384`), mode `TUNNEL`, selectors `10.1.0.0/24 === 10.2.0.0/24`, rekey timers.

### Failure behaviour

```bash
docker compose pause gw-b
docker compose logs -f gw-a        # retransmitting INFORMATIONAL (DPD) ... giving up ... restarting
# Ctrl-C after "giving up"
docker compose unpause gw-b
dce gw-a swanctl --list-sas        # re-established automatically
```

With the lab's faster retransmission settings (Module 2), gw-a declares gw-b dead after about 15–20 seconds. Production defaults take minutes.

### Discussion

- **Why a trap on B?** If site B sends traffic first after an outage, B can bring the tunnel up itself. Combined with `start` on A, the tunnel comes back from either side. When both initiate at once, IKEv2 handles the duplicate and one IKE SA is deleted.
- **Why PFS?** Every CHILD SA rekey runs a fresh ecp384 exchange (Example 3 shows it on the wire).
- **What `dpd_action = restart` costs:** an immediate reconnect attempt. `trap` waits for traffic instead, which is gentler on a peer that is down for maintenance.

---

## Example 2 — Inside the packet: ESP vs AH, tunnel vs transport

### Goal

See the four combinations of protocol and mode on the wire, measure their overhead, and read the fields from the background module: SPI, sequence number, Next Header, ICV.

### Configurations

All five variants use the same IKE settings as Example 1 and differ only in the child. Create the first variant fully, then copy it for the others.

`examples/ex2-esp-tunnel/gw-a.conf`

```text
connections {
  site-a-b {
    version = 2
    local_addrs  = 198.51.100.10
    remote_addrs = 198.51.100.20
    proposals = aes256gcm16-prfsha384-ecp384
    local  { auth = psk  id = gw-a.lab.test }
    remote { auth = psk  id = gw-b.lab.test }
    children {
      c {
        local_ts  = 10.1.0.0/24
        remote_ts = 10.2.0.0/24
        esp_proposals = aes256gcm16
        mode = tunnel
        start_action = start
      }
    }
  }
}
secrets {
  ike-site-a-b {
    id-a = gw-a.lab.test
    id-b = gw-b.lab.test
    secret = "lab-only-psk-site-a-b-6f1c9e"
  }
}
```

`examples/ex2-esp-tunnel/gw-b.conf` — same as Example 1's gw-b file with the child replaced by:

```text
      c {
        local_ts  = 10.2.0.0/24
        remote_ts = 10.1.0.0/24
        esp_proposals = aes256gcm16
        mode = tunnel
      }
```

and without `rekey_time`, `dpd_delay` and `dpd_action` (not needed here).

Make the other variants by copying the folder and changing only the child block on **both** gateways:

```bash
for v in esp-transport ah-tunnel ah-transport esp-null; do cp -r examples/ex2-esp-tunnel examples/ex2-$v; done
```

| Folder | Child block on both gateways |
|---|---|
| `ex2-esp-transport` | Remove `local_ts` and `remote_ts`; set `mode = transport`; keep `esp_proposals = aes256gcm16` |
| `ex2-ah-tunnel` | Replace `esp_proposals` with `ah_proposals = sha256`; `mode = tunnel` |
| `ex2-ah-transport` | Remove the selectors; `ah_proposals = sha256`; `mode = transport` |
| `ex2-esp-null` | `esp_proposals = null-sha256`; `mode = tunnel` |

In the transport variants the protected traffic is **between the gateways themselves** (selectors `dynamic`), so you test with `dce gw-a ping 198.51.100.20` instead of host-to-host.

### Run

For each variant:

```bash
bin/use ex2-esp-tunnel
bin/cap start gw-a ex2-esp-tunnel 'not udp port 500 and not udp port 4500'
dce host-a ping -c3 10.2.0.10            # tunnel variants
# dce gw-a ping -c3 198.51.100.20        # transport variants
bin/cap stop gw-a
dce gw-a ip xfrm state | grep -E 'proto|mode|aead|auth'
```

### What to look for

Open each capture in Wireshark, select a packet on the WAN side and expand the headers. Default ping payload is 56 bytes, so the original packet is 84 bytes (20 IP + 8 ICMP + 56 data).

| Variant | Outer IP src → dst | IP protocol | Visible after outer header | Inner addresses visible? | Expected IP total length |
|---|---|---|---|---|---|
| ESP tunnel | 198.51.100.10 → .20 | 50 | SPI, sequence, then ciphertext | No | about 140 |
| ESP transport | 198.51.100.10 → .20 | 50 | SPI, sequence, then ciphertext | n/a (same as outer) | about 120 |
| AH tunnel | 198.51.100.10 → .20 | 51 | AH header, then **clear** inner IP + ICMP | **Yes** | about 132 |
| AH transport | 198.51.100.10 → .20 | 51 | AH header, then **clear** ICMP | n/a | about 112 |
| ESP-NULL tunnel | 198.51.100.10 → .20 | 50 | SPI, sequence, then **clear** inner packet (enable NULL detection in Wireshark) | Yes | about 132 |

How the ESP tunnel figure is built: 20 (outer IP) + 8 (SPI + sequence) + 8 (IV) + 84 (inner packet) + 2 (pad) + 2 (pad length, next header) + 16 (ICV) = 140.

Other things to check:

- The **SPI** in each direction matches the `in`/`out` values in `swanctl --list-sas`.
- The **sequence number** increases by one per packet, starting at 1.
- In AH, the **Next Header** field is 4 (IPv4) in tunnel mode and 1 (ICMP) in transport mode. In ESP, the same information is inside the encrypted trailer.
- With **ESP-NULL**, Wireshark shows the inner packet and the 16-byte ICV at the end.

Finally, decrypt the ESP-tunnel capture with the keys from `ip xfrm state` (How-to B7) and confirm you see the same ICMP packets as on the LAN side.

### Discussion

- AH shows everything in clear: it only proves integrity and origin. That is why ESP (with encryption, or ESP-NULL when only integrity is needed) has replaced it.
- Transport mode saves the 20-byte outer header but exposes the real endpoints; it only works when the gateways are the communicating hosts.
- The overhead numbers explain the MTU problems in Drill 15.

---

## Example 3 — IKEv2 message by message

### Goal

Follow every IKEv2 exchange in the logs and on the wire: IKE_SA_INIT including an INVALID_KE_PAYLOAD retry, IKE_AUTH, a CHILD SA rekey with PFS, and deletion.

### Configuration

Copy `examples/ex1` to `examples/ex3` and make three changes:

```bash
cp -r examples/ex1 examples/ex3
```

1. In `ex3/gw-a.conf`, offer **ecp256 first**: `proposals = aes256gcm16-prfsha384-ecp256-ecp384`
2. In `ex3/gw-b.conf`, keep `proposals = aes256gcm16-prfsha384-ecp384` (B accepts only ecp384).
3. In **both** children, set `rekey_time = 2m` so you can watch a rekey.

### Run

```bash
bin/cap start gw-a ex3 'udp port 500 or udp port 4500 or esp'
bin/use ex3
sleep 150                                   # wait for one CHILD rekey
dce gw-a swanctl --terminate --ike site-a-b
sleep 2
bin/cap stop gw-a
docker compose logs gw-a | grep -E 'generating|parsed|INVALID_KE|established|rekey|deleting'
```

### Walk through it

Filter Wireshark on `isakmp` and match each message to the table.

| # | Exchange | Direction | Payloads (strongSwan log notation) | What happens |
|---|---|---|---|---|
| 1 | IKE_SA_INIT | A → B | `SA KE No N(NATD_S_IP) N(NATD_D_IP) …` | A proposes, guesses ecp256, sends its ecp256 public value |
| 2 | IKE_SA_INIT | B → A | `N(INVAL_KE)` | B wants ecp384: INVALID_KE_PAYLOAD naming group 20 |
| 3 | IKE_SA_INIT | A → B | `SA KE No N(NATD_S_IP) N(NATD_D_IP) …` | A retries with an ecp384 KE |
| 4 | IKE_SA_INIT | B → A | `SA KE No N(NATD_S_IP) N(NATD_D_IP) …` | B accepts; both derive SKEYSEED and the IKE SA keys |
| 5 | IKE_AUTH | A → B | `IDi IDr AUTH SA TSi TSr …` (encrypted) | A proves the PSK, proposes the CHILD SA and selectors |
| 6 | IKE_AUTH | B → A | `IDr AUTH SA TSi TSr …` (encrypted) | B proves the PSK, accepts; first CHILD SA installed |
| 7 | CREATE_CHILD_SA | either → other | `N(REKEY_SA) SA No KE TSi TSr` | Rekey after ~2 minutes; **KE = PFS** |
| 8 | CREATE_CHILD_SA | response | `SA No KE TSi TSr` | New SPIs; old CHILD SA then deleted |
| 9 | INFORMATIONAL | rekeying side → other | `D` | Delete the old CHILD SA |
| 10 | INFORMATIONAL | A → B | `D` | `--terminate`: delete the IKE SA |

In Wireshark, notice:

- Messages 1–4 are readable: proposals (transforms), Key Exchange data length (97 bytes for an ecp384 point), nonces, NAT detection hashes.
- From message 5 the payload is a single **Encrypted and Authenticated** payload. Decrypt it with How-to B8 to see IDi, AUTH, SA, TSi and TSr.
- The IKE header **Message ID** counts each request/response pair per direction: 0 for IKE_SA_INIT (both attempts), 1 for IKE_AUTH, then 2, 3, …
- The **ESP SPIs change** after the rekey at the same time as the log line `CHILD_SA … rekeyed`.

### Discussion

- The INVALID_KE_PAYLOAD round trip costs one extra round trip on every connection. Putting the peer's preferred group first in your proposal avoids it.
- The first CHILD SA had no KE payload; its keys came from SK_d. Only the rekey (message 7) ran a new DH exchange — that is what PFS adds.

---

## Example 4 — IKEv1: Main Mode, Aggressive Mode, Quick Mode

### Goal

Bring up the same tunnel with IKEv1, compare the message counts with IKEv2, and see why Aggressive Mode with a PSK is unsafe.

### Main Mode

`examples/ex4-main/gw-a.conf`

```text
connections {
  v1-main {
    version = 1
    local_addrs  = 198.51.100.10
    remote_addrs = 198.51.100.20
    proposals = aes256-sha256-modp2048
    local  { auth = psk  id = 198.51.100.10 }
    remote { auth = psk  id = 198.51.100.20 }
    children {
      v1-child {
        local_ts  = 10.1.0.0/24
        remote_ts = 10.2.0.0/24
        esp_proposals = aes256-sha256-modp2048
        start_action = start
      }
    }
  }
}
secrets {
  ike-v1 {
    id-a = 198.51.100.10
    id-b = 198.51.100.20
    secret = "lab-only-psk-ikev1-2b7d4a"
  }
}
```

`examples/ex4-main/gw-b.conf`: mirror it (swap addresses, identities and selectors; no `start_action`).

```bash
bin/cap start gw-a ex4-main 'udp port 500 or udp port 4500'
bin/use ex4-main
sleep 5; bin/cap stop gw-a
dce gw-a swanctl --list-sas | head -3              # shows IKEv1
docker compose logs gw-a | grep -E 'generating|parsed' | tail -12
dce host-a ping -c2 10.2.0.10
```

Count in Wireshark (`isakmp`): **6 Main Mode messages** (Identity Protection exchange) and **3 Quick Mode messages** = 9 messages, against 4 for IKEv2. Messages 5 and 6 of Main Mode are encrypted: the identities are protected.

Identities are IP addresses because, in Main Mode with a PSK, the responder must pick the key **before** it learns the peer's identity, so it can only look it up by IP address.

### Aggressive Mode

```bash
cp -r examples/ex4-main examples/ex4-aggr
```

Changes in **both** files of `ex4-aggr`:

- `aggressive = yes` in the connection
- identities `gw-a.lab.test` / `gw-b.lab.test` (in `local`, `remote` and the secret's `id-*` lines)

strongSwan refuses to answer Aggressive Mode with a PSK unless you explicitly accept the risk. Add a setup script for gw-b:

`examples/ex4-aggr/gw-b.sh`

```bash
#!/bin/sh
cat > /etc/strongswan.d/zz-example.conf <<'EOF'
charon {
  i_dont_care_about_security_and_use_aggressive_mode_psk = yes
}
EOF
```

```bash
bin/cap start gw-a ex4-aggr 'udp port 500 or udp port 4500'
bin/use ex4-aggr
sleep 5; bin/cap stop gw-a
```

In Wireshark: **3 Aggressive Mode messages** + 3 Quick Mode. Open message 1: the **Identification payload is in clear text** (`gw-a.lab.test`). Message 2 contains the responder's identity and its **hash**, computed from the PSK. Anyone who captures message 2 can run an offline dictionary attack against the PSK — no further interaction with the gateway needed. The setting name you just used is strongSwan's way of saying the same.

### Discussion

| | IKEv1 Main + Quick | IKEv1 Aggressive + Quick | IKEv2 |
|---|---|---|---|
| Messages | 9 | 6 | 4 |
| Identities protected | Yes | No | Yes |
| PSK with dynamic peer addresses | No (IP-bound) | Yes, but unsafe | Yes |
| Offline PSK attack from a capture | No | **Yes** | No |

---

## Example 5 — NAT traversal

### Goal

Connect branch C, whose gateway sits behind a NAT router, to site B. Watch NAT detection, the switch to UDP 4500, UDP-encapsulated ESP and keepalives.

### Configuration

`examples/ex5/gw-c.conf`

```text
connections {
  branch-c {
    version = 2
    # no local_addrs: use whatever address the route to B gives (192.168.50.10)
    remote_addrs = 198.51.100.20
    proposals = aes256gcm16-prfsha384-ecp384
    dpd_delay = 10s
    local  { auth = psk  id = gw-c.lab.test }
    remote { auth = psk  id = gw-b.lab.test }
    children {
      c-to-b {
        local_ts  = 10.3.0.0/24
        remote_ts = 10.2.0.0/24
        esp_proposals = aes256gcm16-ecp384
        dpd_action = restart
        start_action = start
      }
    }
  }
}
secrets {
  ike-b-c {
    id-b = gw-b.lab.test
    id-c = gw-c.lab.test
    secret = "lab-only-psk-b-c-91e0aa"
  }
}
```

`examples/ex5/gw-b.conf`

```text
connections {
  branch-c {
    version = 2
    local_addrs = 198.51.100.20
    # no remote_addrs: the branch's public address and port are decided by its NAT
    proposals = aes256gcm16-prfsha384-ecp384
    dpd_delay = 10s
    local  { auth = psk  id = gw-b.lab.test }
    remote { auth = psk  id = gw-c.lab.test }
    children {
      b-to-c {
        local_ts  = 10.2.0.0/24
        remote_ts = 10.3.0.0/24
        esp_proposals = aes256gcm16-ecp384
      }
    }
  }
}
secrets {
  ike-b-c {
    id-b = gw-b.lab.test
    id-c = gw-c.lab.test
    secret = "lab-only-psk-b-c-91e0aa"
  }
}
```

### Run

Capture on the NAT router, which sees both sides of the translation:

```bash
bin/cap start nat-r ex5 'udp port 500 or udp port 4500 or esp'
bin/use ex5
dce host-c ping -c3 10.2.0.10
sleep 25                                   # long enough for one NAT keepalive
bin/cap stop nat-r
```

### Verify

```bash
docker compose logs gw-c | grep -iE 'behind NAT|keep'     # local host is behind NAT, sending keep alives
docker compose logs gw-b | grep -i 'behind NAT'           # remote host is behind NAT
dce gw-b swanctl --list-sas | grep remote                 # remote 'gw-c.lab.test' @ 198.51.100.30[4500]
dce gw-b ip xfrm state | grep encap                       # encap type espinudp sport 4500 dport 4500
```

In Wireshark (two views of each packet, one per interface of nat-r):

| Packet | Home side (before NAT) | WAN side (after NAT) |
|---|---|---|
| IKE_SA_INIT | 192.168.50.10:500 → 198.51.100.20:500 | 198.51.100.30:500 (or another port) → 198.51.100.20:500 |
| IKE_AUTH | 192.168.50.10:4500 → 198.51.100.20:4500, starts with 4 zero bytes (non-ESP marker) | 198.51.100.30:4500 → … |
| ESP | **UDP 4500** carrying ESP | UDP 4500 |
| Keepalive | 1-byte UDP payload `0xff` every 20 s | same |

Open IKE_SA_INIT and expand the **NAT_DETECTION_SOURCE_IP** notify: it is a SHA-1 hash of the SPIs, address and port gw-c believes it uses. gw-b computes the hash of what it actually sees (198.51.100.30) — they differ, so NAT is detected.

### Discussion

- gw-b cannot initiate to gw-c: there is no fixed address and the NAT only forwards packets for an existing mapping. The branch must initiate, and keepalives keep the mapping alive. This is exactly how SD-WAN and SSE branch tunnels behave behind carrier NAT.
- UDP encapsulation adds 8 bytes per packet.
- Try AH through this NAT in Drill 4.

---

## Example 6 — Route-based VPN with XFRM interfaces

### Goal

Rebuild the A–B tunnel as a route-based VPN: one XFRM interface per side, wide traffic selectors, routing decides what is encrypted. Then add a new subnet with a single route, without touching IPsec.

### Setup scripts

`examples/ex6/gw-a.sh`

```bash
#!/bin/sh
WAN_IF=$(ip -o route get 198.51.100.20 | sed -n 's/.* dev \([^ ]*\).*/\1/p')
ip link add ipsec-ab type xfrm dev "$WAN_IF" if_id 42
ip addr add 169.254.10.1/30 dev ipsec-ab
ip link set ipsec-ab mtu 1400 up
ip route add 10.2.0.0/24 dev ipsec-ab
# route-based: the routing table decides, so strongSwan must not install its own routes
cat > /etc/strongswan.d/zz-example.conf <<'EOF'
charon { install_routes = no }
EOF
```

`examples/ex6/gw-b.sh`

```bash
#!/bin/sh
WAN_IF=$(ip -o route get 198.51.100.10 | sed -n 's/.* dev \([^ ]*\).*/\1/p')
ip link add ipsec-ba type xfrm dev "$WAN_IF" if_id 42
ip addr add 169.254.10.2/30 dev ipsec-ba
ip link set ipsec-ba mtu 1400 up
ip route add 10.1.0.0/24 dev ipsec-ba
# a second network on site B, not yet routed from A
ip addr add 10.22.0.1/24 dev lo
cat > /etc/strongswan.d/zz-example.conf <<'EOF'
charon { install_routes = no }
EOF
```

The interface IDs (`if_id 42`) only have to match within each gateway, between its interface and its SAs.

### Configuration

`examples/ex6/gw-a.conf`

```text
connections {
  site-a-b-rb {
    version = 2
    local_addrs  = 198.51.100.10
    remote_addrs = 198.51.100.20
    proposals = aes256gcm16-prfsha384-ecp384
    dpd_delay = 10s
    local  { auth = psk  id = gw-a.lab.test }
    remote { auth = psk  id = gw-b.lab.test }
    children {
      rb {
        local_ts  = 0.0.0.0/0
        remote_ts = 0.0.0.0/0
        if_id_in  = 42
        if_id_out = 42
        esp_proposals = aes256gcm16-ecp384
        dpd_action = restart
        start_action = start
      }
    }
  }
}
secrets {
  ike-site-a-b {
    id-a = gw-a.lab.test
    id-b = gw-b.lab.test
    secret = "lab-only-psk-site-a-b-6f1c9e"
  }
}
```

`examples/ex6/gw-b.conf`: the same with addresses, identities swapped, no `start_action` (or `trap`), same `if_id_in`/`if_id_out = 42` and `0.0.0.0/0` selectors.

### Run and verify

```bash
bin/use ex6
dce gw-a swanctl --list-sas | grep -E 'INSTALLED|local|remote'   # 0.0.0.0/0 === 0.0.0.0/0
dce gw-a ip xfrm policy | grep -E 'if_id|dir'                      # policies carry if_id 0x2a
dce gw-a ip -d link show ipsec-ab                                  # xfrm if_id 0x2a
dce host-a ping -c3 10.2.0.10                                      # routed into ipsec-ab: works
dce gw-a ping -c2 169.254.10.2                                     # the tunnel's own addresses
```

### Add a subnet with one route

```bash
dce host-a ping -c2 -W1 10.22.0.1                                 # fails: no route on gw-a
dce gw-a ip route add 10.22.0.0/24 dev ipsec-ab
dce host-a ping -c2 10.22.0.1                                     # works, no IPsec change
dce gw-a swanctl --list-sas | grep -c INSTALLED                    # still one CHILD SA
```

In the policy-based Example 1, the same change needs new traffic selectors on both gateways and a renegotiation (Drill 1).

### Discussion

- The 0.0.0.0/0 selectors do **not** capture all traffic: policies with an `if_id` only apply to packets routed into the interface with that ID. IKE itself and normal internet traffic are unaffected.
- The tunnel now has an interface, so routing protocols can run over it (Drill 11), and failover between tunnels becomes a routing decision (capstone).

---

## Example 7 — Remote access with certificates and virtual IPs

### Goal

Connect the road warrior `rw` (behind NAT) to site B. Both sides authenticate with certificates, the client receives a virtual IP from a pool, and only site B's network goes through the tunnel (split tunnel).

### Prerequisites

Create the lab PKI and install the certificates (How-to B11).

### Configuration

`examples/ex7/gw-b.conf`

```text
connections {
  rw-access {
    version = 2
    local_addrs = 198.51.100.20
    proposals = aes256gcm16-prfsha384-ecp384
    pools = rw-pool
    dpd_delay = 30s
    local {
      auth = pubkey
      certs = gw-bCert.pem
      id = gw-b.lab.test
    }
    remote {
      auth = pubkey
      cacerts = caCert.pem          # any client with a certificate from our CA
    }
    children {
      rw-lan {
        local_ts = 10.2.0.0/24      # split tunnel: only site B
        esp_proposals = aes256gcm16-ecp384
      }
    }
  }
}
pools {
  rw-pool {
    addrs = 10.99.0.0/24
    dns   = 10.2.0.53
  }
}
```

`examples/ex7/rw.conf`

```text
connections {
  to-site-b {
    version = 2
    remote_addrs = 198.51.100.20
    vips = 0.0.0.0
    proposals = aes256gcm16-prfsha384-ecp384
    local {
      auth = pubkey
      certs = carolCert.pem
      id = carol@lab.test
    }
    remote {
      auth = pubkey
      id = gw-b.lab.test             # must match a SAN in the gateway certificate
    }
    children {
      to-lan-b {
        remote_ts = 10.2.0.0/24
        esp_proposals = aes256gcm16-ecp384
        start_action = start
      }
    }
  }
}
```

No PSK secrets: the private keys in `nodes/<node>/private/` are loaded automatically.

### Run and verify

```bash
bin/use ex7
dce gw-b swanctl --list-certs | grep -E 'subject|issuer' | head
dce gw-b swanctl --list-pools --leases            # 10.99.0.1 leased to carol@lab.test
dce rw ip addr | grep 10.99                        # virtual IP on the client
dce rw ping -c3 10.2.0.10                          # to site B through the tunnel
dce host-b ping -c2 10.99.0.1                      # site B can reach the client
dce rw swanctl --list-sas | grep -E 'remote|local|10\.'
docker compose logs gw-b | grep -E 'CP|IRAS|assigning virtual IP|authentication of'
```

The logs show `CP(ADDR DNS)` in IKE_AUTH: the **configuration payload** carrying the address and DNS server.

### Discussion

- The gateway authenticates with its certificate; the client checks that the certificate is signed by the lab CA **and** contains `gw-b.lab.test`. Without the identity check, any certificate from the same CA could impersonate the gateway.
- Split tunnel: only 10.2.0.0/24 is in the selectors. Drill 13 turns this into a full tunnel.
- The client is behind NAT and nothing special was configured: NAT-T and keepalives just work with IKEv2.
- Drill 14 replaces the client certificate with username and password (EAP).

---

## Example 8 — Crypto hardening and post-quantum

### Goal

See what happens when a legacy partner offers outdated algorithms, decide what to accept, and then upgrade the A–B tunnel to a hybrid post-quantum key exchange.

### Part 1 — A legacy partner

Branch C plays a partner with old equipment.

`examples/ex8-legacy/gw-c.conf`: copy `examples/ex5/gw-c.conf` and change the proposals to:

```text
    proposals = 3des-sha1-modp1024
    ...
        esp_proposals = 3des-sha1
```

`examples/ex8-legacy/gw-b.conf`: copy `examples/ex5/gw-b.conf` unchanged (modern proposals only).

```bash
bin/use ex8-legacy
docker compose logs gw-b | grep -iE 'received proposals|configured proposals|NO_PROPOSAL'
```

```text
[CFG] received proposals: IKE:3DES_CBC/HMAC_SHA1_96/PRF_HMAC_SHA1/MODP_1024
[CFG] configured proposals: IKE:AES_GCM_16_256/PRF_HMAC_SHA2_384/ECP_384
[IKE] received proposals unacceptable
[ENC] generating IKE_SA_INIT response 0 [ N(NO_PROP) ]
```

This is the most common interoperability failure. The log shows both lists side by side, so you can see exactly what to align. The right answer is to move the partner to modern algorithms, not to weaken your gateway.

Fix it by setting the partner's proposals back to `aes256gcm16-prfsha384-ecp384` / `aes256gcm16-ecp384`, run `bin/use ex8-legacy` again, and confirm the tunnel comes up.

### Part 2 — Hybrid post-quantum key exchange

Check support first:

```bash
dce gw-a swanctl --list-algs | grep -iE 'mlkem|x25519'
```

If ML-KEM is listed, copy Example 1 and change the proposals on **both** gateways:

```bash
cp -r examples/ex1 examples/ex8-pq
```

```text
    proposals = aes256gcm16-prfsha384-x25519-ke1_mlkem768
    ...
        esp_proposals = aes256gcm16-x25519-ke1_mlkem768
```

```bash
bin/cap start gw-a ex8-pq 'udp port 500 or udp port 4500'
bin/use ex8-pq
sleep 5; bin/cap stop gw-a
dce gw-a swanctl --list-sas | head -5
docker compose logs gw-a | grep -E 'IKE_INTERMEDIATE|KE1|ML_KEM|established'
```

What you should see:

- `swanctl --list-sas` lists both key exchanges, for example `…/CURVE_25519/KE1_ML_KEM_768`.
- An **IKE_INTERMEDIATE** exchange appears between IKE_SA_INIT and IKE_AUTH. It carries the ML-KEM public key (1184 bytes for ML-KEM-768) and the encapsulated secret.
- Six IKE messages instead of four. The extra round trip is the price of quantum resistance today.

If ML-KEM is not listed, note the result and read on: the configuration is the same on any strongSwan 6.x build with an ML-KEM provider (the `ml` plugin, OpenSSL 3.5+, AWS-LC, Botan or wolfSSL).

### Discussion

- Hybrid means the session key depends on **both** X25519 and ML-KEM. An attacker must break both.
- The same keyword syntax adds PQ protection to CHILD SA rekeys (PFS).
- Drill 16 turns this example into a written crypto policy for your gateways.
