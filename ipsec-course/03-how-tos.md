# Module 3 — How-tos

**Part A** builds your first working tunnel and the habit of checking every layer. Do it once, in order.
**Part B** is a cookbook: short recipes, one feature each. The examples and drills refer back to them.

Conventions:

- `dce` is the alias for `docker compose exec` (Module 2, 2.4). Run everything from `~/ipsec-lab`.
- Configs live in `examples/<folder>/<node>.conf`; `bin/use <folder>` activates them.
- Pre-shared keys in this course are lab values. Real PSKs should be long and random: `openssl rand -base64 32`.

---

# Part A — Your first tunnel

## A1. Write the configuration

A site-to-site tunnel between site A (10.1.0.0/24) and site B (10.2.0.0/24), IKEv2, pre-shared key, tunnel mode, policy-based.

`examples/ex0/gw-a.conf`

```text
connections {
  a-b {
    version = 2
    local_addrs  = 198.51.100.10
    remote_addrs = 198.51.100.20
    proposals = aes256gcm16-prfsha384-ecp384
    local {
      auth = psk
      id = gw-a.lab.test
    }
    remote {
      auth = psk
      id = gw-b.lab.test
    }
    children {
      lan-a-lan-b {
        local_ts  = 10.1.0.0/24
        remote_ts = 10.2.0.0/24
        esp_proposals = aes256gcm16
        start_action = start
      }
    }
  }
}

secrets {
  ike-a-b {
    id-a = gw-a.lab.test
    id-b = gw-b.lab.test
    secret = "lab-only-psk-a-b-0123456789"
  }
}
```

`examples/ex0/gw-b.conf` is the mirror image: swap the addresses, identities and traffic selectors. Only one side needs `start_action = start`; the other waits.

```text
connections {
  b-a {
    version = 2
    local_addrs  = 198.51.100.20
    remote_addrs = 198.51.100.10
    proposals = aes256gcm16-prfsha384-ecp384
    local {
      auth = psk
      id = gw-b.lab.test
    }
    remote {
      auth = psk
      id = gw-a.lab.test
    }
    children {
      lan-b-lan-a {
        local_ts  = 10.2.0.0/24
        remote_ts = 10.1.0.0/24
        esp_proposals = aes256gcm16
      }
    }
  }
}

secrets {
  ike-a-b {
    id-a = gw-a.lab.test
    id-b = gw-b.lab.test
    secret = "lab-only-psk-a-b-0123456789"
  }
}
```

Connection and child names are local labels; they do not have to match between peers.

## A2. Activate and watch it come up

```bash
mkdir -p examples/ex0      # then create the two files above
bin/use ex0
docker compose logs --since 30s gw-a | grep -E 'IKE_SA|CHILD_SA|established'
```

Expected log lines on gw-a (abridged):

```text
[IKE] initiating IKE_SA a-b[1] to 198.51.100.20
[ENC] generating IKE_SA_INIT request 0 [ SA KE No N(NATD_S_IP) N(NATD_D_IP) ... ]
[ENC] parsed IKE_SA_INIT response 0 [ SA KE No N(NATD_S_IP) N(NATD_D_IP) ... ]
[ENC] generating IKE_AUTH request 1 [ IDi IDr AUTH SA TSi TSr N(...) ]
[ENC] parsed IKE_AUTH response 1 [ IDr AUTH SA TSi TSr N(...) ]
[IKE] IKE_SA a-b[1] established between 198.51.100.10[gw-a.lab.test]...198.51.100.20[gw-b.lab.test]
[IKE] CHILD_SA lan-a-lan-b{1} established with SPIs c1a2b3c4_i c5d6e7f8_o and TS 10.1.0.0/24 === 10.2.0.0/24
```

Two request/response pairs: **IKE_SA_INIT** and **IKE_AUTH** — the four messages from the background module.

## A3. Verify every layer

**1. The IKE daemon's view:**

```bash
dce gw-a swanctl --list-sas
```

```text
a-b: #1, ESTABLISHED, IKEv2, 1a2b3c4d5e6f7a8b_i* 9c8d7e6f5a4b3c2d_r
  local  'gw-a.lab.test' @ 198.51.100.10[500]
  remote 'gw-b.lab.test' @ 198.51.100.20[500]
  AES_GCM_16-256/PRF_HMAC_SHA2_384/ECP_384
  established 12s ago, rekeying in 3h52m
  lan-a-lan-b: #1, reqid 1, INSTALLED, TUNNEL, ESP:AES_GCM_16-256
    installed 12s ago, rekeying in 51m, expires in 59m
    in  c1a2b3c4,      0 bytes,     0 packets
    out c5d6e7f8,      0 bytes,     0 packets
    local  10.1.0.0/24
    remote 10.2.0.0/24
```

The IKE SA has two 64-bit SPIs (`_i` initiator, `_r` responder; `*` marks yours). The CHILD SA has two 32-bit SPIs, **in** and **out** — the pair of one-way SAs.

**2. The kernel's view (SAD and SPD):**

```bash
dce gw-a ip xfrm state      # SAs: one per direction
dce gw-a ip xfrm policy     # policies: out, in, fwd
```

You will see two states (`proto esp spi 0x...`) and three policies for the subnet pair: `dir out` (encrypt what leaves), `dir in` and `dir fwd` (accept decrypted traffic for this host and for forwarding).

**3. Traffic:**

```bash
dce host-a ping -c3 10.2.0.10        # now works
dce gw-a swanctl --list-sas | grep -E ' in | out '    # packet counters increased
```

**4. On the wire:**

```bash
bin/cap start gw-a ex0
dce host-a ping -c3 10.2.0.10
bin/cap stop gw-a
```

Open `captures/ex0.pcap` in Wireshark. On the LAN interface you see the ICMP echo requests from 10.1.0.10 to 10.2.0.10. On the WAN interface the same packets appear as **ESP between 198.51.100.10 and 198.51.100.20** — inner addresses hidden, content encrypted.

You now have the four checks used throughout the course: **logs, `swanctl --list-sas`, `ip xfrm`, packets**.

---

# Part B — Cookbook

## B1. Anatomy of `swanctl.conf`

```text
connections {
  <name> {                  # one IKE SA definition
    version, local_addrs, remote_addrs, proposals, dpd_delay, encap, pools, vips, ...
    local  { auth, id, certs, ... }     # how I authenticate
    remote { auth, id, cacerts, ... }   # how I expect the peer to authenticate
    children {
      <child> {             # one CHILD SA definition
        local_ts, remote_ts, esp_proposals | ah_proposals, mode,
        start_action, dpd_action, rekey_time, if_id_in, if_id_out, updown, ...
      }
    }
  }
}
secrets     { ike-<x> {...}  eap-<x> {...}  private-<x> {...} }
pools       { <name> { addrs, dns, ... } }       # virtual IPs for clients
authorities { <name> { cacert, crl_uris, ... } } # CA settings
```

Rules worth remembering:

- `local` describes **me**, `remote` the **peer**.
- Always set `auth` on both sides; defaults changed between strongSwan versions.
- Omitted `local_ts` / `remote_ts` default to `dynamic`: the IKE address (or virtual IP) of that side, as used by transport mode and remote access.

## B2. Load, start, stop, rekey

```bash
dce gw-a swanctl --load-all                       # reload configs and secrets after editing active.conf
dce gw-a swanctl --initiate --child lan-a-lan-b   # bring up a child (and its IKE SA if needed)
dce gw-a swanctl --terminate --ike a-b            # tear down an IKE SA and its children
dce gw-a swanctl --rekey --child lan-a-lan-b      # force a CHILD SA rekey
dce gw-a swanctl --rekey --ike a-b                # force an IKE SA rekey
```

`bin/use` restarts the nodes instead, which is the cleanest way to switch examples.

## B3. Inspect configuration and state

| Command | Shows |
|---|---|
| `swanctl --list-conns` | Loaded connection definitions |
| `swanctl --list-sas` | Active IKE and CHILD SAs, algorithms, SPIs, counters, timers |
| `swanctl --list-pols` | Trap, pass and drop policies (shunts) |
| `swanctl --list-certs` | Loaded certificates |
| `swanctl --list-pools --leases` | Virtual IP pools and who has which address |
| `swanctl --list-algs` | Algorithms the daemon supports (check for `mlkem`) |
| `swanctl --stats` | Daemon uptime, worker threads, SA counts |

## B4. Read the kernel's IPsec state

```bash
dce gw-a ip xfrm state             # SAD: algorithms, keys, SPI, mode, replay window
dce gw-a ip -s xfrm state          # + counters: bytes, packets, replay and integrity errors
dce gw-a ip xfrm policy            # SPD: selectors, direction, template (tmpl)
dce gw-a ip xfrm monitor           # live events: acquire, expire, new SAs (Ctrl-C to stop)
dce gw-a ip route show table 220   # routes strongSwan installs for policy-based tunnels
```

In `ip xfrm policy` output, a `tmpl src … dst … proto esp mode tunnel` line is the link between a policy and the SA that will protect it.

## B5. Follow the logs

```bash
docker compose logs -f gw-a                 # daemon output (log levels from strongswan-lab.conf)
dce gw-a swanctl --log                      # live log stream through the control interface
```

Log subsystems you will meet: `IKE` (state machine), `ENC` (message payloads), `CFG` (config matching), `KNL` (kernel interface), `NET` (packets sent/received), `CHD` (CHILD SAs).

## B6. Capture packets

```bash
bin/cap start gw-a my-capture 'esp or udp port 500 or udp port 4500 or icmp'
# ... generate traffic ...
bin/cap stop gw-a
```

Quick look without Wireshark, inside the container:

```bash
dce gw-a tshark -r /captures/my-capture.pcap -Y esp -T fields \
  -e frame.number -e ip.src -e ip.dst -e esp.spi -e esp.sequence
```

## B7. Decrypt ESP in Wireshark

1. Get the keys from the kernel:
   ```bash
   dce gw-a ip xfrm state
   ```
   ```text
   src 198.51.100.10 dst 198.51.100.20
       proto esp spi 0xc5d6e7f8 reqid 1 mode tunnel
       aead rfc4106(gcm(aes)) 0x8f3a…(72 hex digits) 128
   ```
   For AES-GCM the hex string is the 32-byte key followed by the 4-byte salt.
2. Wireshark → **Settings/Preferences → Protocols → ESP**: tick **Attempt to detect/decode encrypted ESP payloads**, then **Edit…** the **ESP SAs** table and add one row per direction:

| Field | Value |
|---|---|
| Protocol | IPv4 |
| Src IP / Dest IP | 198.51.100.10 / 198.51.100.20 (and the reverse for the other SA) |
| SPI | `0xc5d6e7f8` |
| Encryption | AES-GCM with 16 octet ICV [RFC4106] |
| Encryption Key | `0x` + the full hex string (key and salt) |
| Authentication | NULL |

3. The ESP packets now show the inner IP header and ICMP. Keys change at every rekey; add the new SAs or capture within one SA lifetime.

## B8. Decrypt IKEv2 in Wireshark

The IKE_AUTH and later messages are encrypted with SK_ei/SK_er. strongSwan prints them only at log level 4.

1. Temporarily set `ike = 4` in `lab/strongswan-lab.conf`, then `docker compose restart gw-a`.
2. Capture while the IKE SA comes up, then find the keys:
   ```bash
   docker compose logs gw-a | grep -A3 -E 'Sk_e[ir] secret|Sk_a[ir] secret'
   dce gw-a swanctl --list-sas | head -1       # the IKE SA's initiator and responder SPIs
   ```
3. Wireshark → **Protocols → ISAKMP → IKEv2 Decryption Table**: add Initiator SPI, Responder SPI, SK_ei, SK_er, the encryption algorithm (AES-GCM with 16 octet ICV, 256-bit key) and, for AEAD, integrity NONE. Keys are the hex bytes from the log, without spaces.
4. **Set `ike` back to 2** and restart. Level 4 writes secrets to the log.

## B9. Proposals

Syntax: algorithms joined by `-`, alternatives separated by `,`. The first acceptable proposal on the responder wins.

```text
proposals     = aes256gcm16-prfsha384-ecp384, aes128gcm16-prfsha256-x25519   # IKE SA
esp_proposals = aes256gcm16-ecp384, aes128gcm16                              # CHILD SA (+ PFS group)
esp_proposals = aes256-sha256-modp2048                                       # CBC + HMAC + PFS
esp_proposals = null-sha256                                                  # integrity only (lab use)
ah_proposals  = sha256                                                       # AH instead of ESP
```

| Part | IKE (`proposals`) | ESP (`esp_proposals`) |
|---|---|---|
| Encryption | `aes256gcm16`, `chacha20poly1305`, `aes256` | same, or `null` |
| Integrity | needed only for non-AEAD: `sha256`, `sha384` | same |
| PRF | `prfsha256`, `prfsha384` | — |
| DH group | **required** (`ecp384`, `x25519`, `modp2048`) | optional = **PFS** |

What was negotiated appears in `swanctl --list-sas` (e.g. `AES_GCM_16-256/PRF_HMAC_SHA2_384/ECP_384`).

## B10. Pre-shared keys and identities

```text
local  { auth = psk  id = gw-a.lab.test }
remote { auth = psk  id = gw-b.lab.test }
...
secrets {
  ike-a-b {
    id-a = gw-a.lab.test      # the secret applies between these identities
    id-b = gw-b.lab.test
    secret = "..."            # or 0x<hex> / 0s<base64>
  }
}
```

Identity types are inferred: `198.51.100.10` (IP), `gw-a.lab.test` (FQDN), `user@lab.test` (email), `"C=IL, O=Lab, CN=gw-a"` (distinguished name). If the identity the peer sends does not match `remote.id`, authentication fails even with the right key.

## B11. A lab PKI with the `pki` tool

Run once; it creates a CA, a certificate for gw-b and one for a user, `carol`.

```bash
mkdir -p pki
docker compose run --rm --no-deps -v "$PWD/pki:/pki" --entrypoint sh gw-b -c '
cd /pki
pki --gen --type ecdsa --size 384 --outform pem > caKey.pem
pki --self --ca --lifetime 3650 --in caKey.pem --type ecdsa \
    --dn "C=IL, O=IPsec Lab, CN=IPsec Lab Root CA" --outform pem > caCert.pem

pki --gen --type ecdsa --size 384 --outform pem > gw-bKey.pem
pki --req --type priv --in gw-bKey.pem --dn "C=IL, O=IPsec Lab, CN=gw-b.lab.test" \
    --san gw-b.lab.test --san 198.51.100.20 --outform pem > gw-bReq.pem
pki --issue --cacert caCert.pem --cakey caKey.pem --type pkcs10 --in gw-bReq.pem \
    --serial 01 --lifetime 365 --flag serverAuth --flag ikeIntermediate --outform pem > gw-bCert.pem

pki --gen --type ecdsa --size 384 --outform pem > carolKey.pem
pki --req --type priv --in carolKey.pem --dn "C=IL, O=IPsec Lab, CN=carol@lab.test" \
    --san carol@lab.test --outform pem > carolReq.pem
pki --issue --cacert caCert.pem --cakey caKey.pem --type pkcs10 --in carolReq.pem \
    --serial 02 --lifetime 365 --flag clientAuth --outform pem > carolCert.pem
'
# install: CA everywhere, each identity on its own node
for n in gw-b rw; do cp pki/caCert.pem nodes/$n/x509ca/; done
cp pki/gw-bCert.pem nodes/gw-b/x509/ && cp pki/gw-bKey.pem nodes/gw-b/private/
cp pki/carolCert.pem nodes/rw/x509/  && cp pki/carolKey.pem nodes/rw/private/
dce gw-b pki --print --in /etc/swanctl/x509/gw-bCert.pem
```

swanctl loads everything in `x509ca/`, `x509/` and `private/` automatically. Keep `pki/caKey.pem` out of Git.

## B12. Traffic selectors

```text
local_ts  = 10.1.0.0/24, 10.11.0.0/24        # several subnets in one CHILD SA (IKEv2)
remote_ts = 10.2.0.0/24[tcp/443]             # protocol and port
remote_ts = 10.2.0.10/32[icmp]
local_ts  = 0.0.0.0/0                         # everything (route-based, full tunnel)
local_ts  = dynamic                           # my IKE address or virtual IP
```

**Narrowing:** if gw-a proposes `10.1.0.0/16 === 10.2.0.0/24` and gw-b is configured for `10.2.0.0/24 === 10.1.0.0/24`, gw-b narrows the result to `10.1.0.0/24`. Disjoint selectors produce **TS_UNACCEPTABLE**.

## B13. Transport mode

```text
children {
  host-to-host {
    mode = transport            # request transport mode
    # local_ts / remote_ts omitted = dynamic: the two gateway addresses
    esp_proposals = aes256gcm16
    start_action = start
  }
}
```

Both peers must allow transport mode, otherwise the responder falls back to tunnel mode. Check `TRANSPORT` in `swanctl --list-sas` and `mode transport` in `ip xfrm state`.

## B14. AH

```text
children {
  ah-test {
    ah_proposals = sha256       # use AH; no esp_proposals in this child
    mode = tunnel               # or transport
  }
}
```

The kernel state shows `proto ah` and `auth-trunc hmac(sha256) … 128`. Remember: AH fails through NAT (Drill 4).

## B15. ESP-NULL: integrity without encryption

```text
esp_proposals = null-sha256
```

Useful in the lab: Wireshark shows the inner packets without decryption keys (enable **Attempt to detect/decode NULL encrypted ESP payloads** in the ESP preferences). Never use it in production when confidentiality is required.

## B16. Lifetimes, rekeying and PFS

```text
connections {
  a-b {
    rekey_time = 4h              # IKE SA rekey (default 4h)
    children {
      lan-a-lan-b {
        rekey_time = 2m          # CHILD SA rekey (default 1h); short only for the lab
        life_bytes = 100M        # optional volume limit
        esp_proposals = aes256gcm16-ecp384   # DH group = PFS on rekey
      }
    }
  }
}
```

Watch the SPIs change: `watch -n5 "docker compose exec -T gw-a swanctl --list-sas"`. In the logs, a CHILD rekey shows `CREATE_CHILD_SA request … [ N(REKEY_SA) SA No KE TSi TSr ]` — the `KE` payload is PFS.

## B17. Dead peer detection

```text
connections {
  a-b {
    dpd_delay = 10s               # liveness check when nothing received for 10 s
    children {
      lan-a-lan-b {
        dpd_action = restart      # clear | trap | restart
      }
    }
  }
}
```

Test: `docker compose pause gw-b`, watch `docker compose logs -f gw-a` (retransmits, then "giving up"), `docker compose unpause gw-b`. With `restart`, gw-a reconnects on its own.

## B18. On-demand tunnels

```text
start_action = trap
```

Installs a **trap policy** instead of starting the tunnel. The first matching packet triggers an acquire and IKE negotiation. Check with `swanctl --list-pols` (shows the trap) and `ip xfrm monitor` (shows the `acquire`). The first packet or two are lost while the SA is negotiated.

## B19. NAT traversal

- Detection is automatic. In the logs of the side behind NAT: `local host is behind NAT, sending keep alives`; on the other side: `remote host is behind NAT`.
- After detection, IKE moves to UDP 4500 and ESP is UDP-encapsulated: `ip xfrm state` shows `encap type espinudp sport 4500 dport 4500`.
- Force encapsulation without NAT (for UDP-only firewalls):
  ```text
  connections { a-b { encap = yes } }
  ```

## B20. XFRM interfaces (route-based)

Setup script for gw-a (`examples/<folder>/gw-a.sh`, run by the entrypoint before strongSwan starts):

```bash
#!/bin/sh
WAN_IF=$(ip -o route get 198.51.100.20 | sed -n 's/.* dev \([^ ]*\).*/\1/p')
ip link add ipsec-ab type xfrm dev "$WAN_IF" if_id 42
ip addr add 169.254.10.1/30 dev ipsec-ab
ip link set ipsec-ab up mtu 1400
ip route add 10.2.0.0/24 dev ipsec-ab
```

Child configuration:

```text
children {
  route-based {
    local_ts  = 0.0.0.0/0
    remote_ts = 0.0.0.0/0
    if_id_in  = 42
    if_id_out = 42
    esp_proposals = aes256gcm16
  }
}
```

The SAs and policies carry `if_id 0x2a`. Only traffic **routed** into `ipsec-ab` is encrypted; the wide selectors no longer capture everything.

## B21. Updown scripts

Run a script when a CHILD SA comes up or goes down:

```text
children { lan-a-lan-b { updown = /etc/swanctl/updown.sh } }
```

```bash
#!/bin/sh
# environment provided by strongSwan: PLUTO_VERB, PLUTO_PEER, PLUTO_MY_CLIENT,
# PLUTO_PEER_CLIENT, PLUTO_IF_ID_OUT, PLUTO_CONNECTION, ...
case "$PLUTO_VERB" in
  up-client)   logger -t updown "UP   $PLUTO_CONNECTION $PLUTO_PEER_CLIENT" ;;
  down-client) logger -t updown "DOWN $PLUTO_CONNECTION $PLUTO_PEER_CLIENT" ;;
esac
```

Put the script in `nodes/<node>/` and make it executable. Typical uses: add or remove routes (capstone), firewall rules, alerts.

## B22. Virtual IPs for remote access

Server (gw-b):

```text
connections {
  rw {
    pools = rw-pool
    ...
  }
}
pools {
  rw-pool {
    addrs = 10.99.0.0/24
    dns   = 10.2.0.53
  }
}
```

Client (rw):

```text
connections {
  home {
    vips = 0.0.0.0              # request any address
    ...
  }
}
```

`swanctl --list-pools --leases` on the server shows the lease; on the client, `ip addr` shows the virtual IP and `ip route show table 220` the route into the tunnel.

## B23. IKEv1

```text
connections {
  a-b-v1 {
    version = 1
    aggressive = no             # yes = Aggressive Mode (avoid with PSK)
    local_addrs  = 198.51.100.10
    remote_addrs = 198.51.100.20
    proposals = aes256-sha256-modp2048
    local  { auth = psk  id = 198.51.100.10 }    # Main Mode + PSK: use IP identities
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
```

The logs show `Main Mode` / `Quick Mode` messages instead of IKE_SA_INIT / IKE_AUTH, and `swanctl --list-sas` shows `IKEv1`. On strongSwan 6.1+, IKEv1 must be enabled at build time (Module 2, 2.9).

## B24. Post-quantum hybrid key exchange

```bash
dce gw-a swanctl --list-algs | grep -i mlkem
```

If ML-KEM is listed:

```text
proposals     = aes256gcm16-prfsha384-x25519-ke1_mlkem768
esp_proposals = aes256gcm16-x25519-ke1_mlkem768      # hybrid PFS for CHILD SAs too
```

The logs then show an additional **IKE_INTERMEDIATE** exchange between IKE_SA_INIT and IKE_AUTH, carrying the ML-KEM public key and ciphertext.

## B25. MTU and MSS

```bash
# largest ping that passes the tunnel without fragmentation (DF set)
dce host-a ping -c1 -M do -s 1410 10.2.0.10
dce host-a ping -c1 -M do -s 1472 10.2.0.10       # expect "message too long" / frag needed

# clamp TCP MSS on a gateway (put this in examples/<folder>/gw-a.sh to make it permanent)
dce gw-a iptables -t mangle -A FORWARD -p tcp --tcp-flags SYN,RST SYN -j TCPMSS --set-mss 1360

# throughput test through the tunnel
dce -d host-b iperf3 -s
dce host-a iperf3 -c 10.2.0.10 -t 5
```

## B26. Reset and clean up

```bash
bin/use empty                       # no active configs, all SAs gone
docker compose down                 # remove containers and networks
docker image rm ipsec-lab:1         # remove the image (rebuilt on next "up --build")
rm -f captures/*.pcap
```
