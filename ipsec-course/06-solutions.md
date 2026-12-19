# Module 6 — Model Solutions

These are model answers, not the only correct ones. Where a configuration differs from an example only in a few lines, the solution shows those lines and says which file they replace.

---

## Drill 1 — Add a subnet to a policy-based tunnel

Setup on site A, both variants: `examples/d1a/gw-a.sh` (and the same in `d1b`)

```bash
#!/bin/sh
ip addr add 10.11.0.1/24 dev lo
```

### (a) One CHILD SA, two selectors

Start from Example 1 (`cp -r examples/ex1 examples/d1a`), then:

- gw-a child `a-to-b`: `local_ts = 10.1.0.0/24, 10.11.0.0/24`
- gw-b child `b-to-a`: `remote_ts = 10.1.0.0/24, 10.11.0.0/24`

### (b) Two CHILD SAs

`cp -r examples/ex1 examples/d1b`, then add a second child next to the first on each gateway:

```text
      a11-to-b {                          # gw-a
        local_ts  = 10.11.0.0/24
        remote_ts = 10.2.0.0/24
        esp_proposals = aes256gcm16-ecp384
        start_action = start
      }
```

```text
      b-to-a11 {                          # gw-b
        local_ts  = 10.2.0.0/24
        remote_ts = 10.11.0.0/24
        esp_proposals = aes256gcm16-ecp384
        start_action = trap
      }
```

### Verify

```bash
bin/use d1a && dce host-b ping -c2 10.11.0.1
dce gw-a swanctl --list-sas | grep -c INSTALLED          # 1
dce gw-a ip xfrm policy | grep -c 'dir out'              # 2 (one per selector pair)
bin/use d1b && dce host-b ping -c2 10.11.0.1
dce gw-a swanctl --list-sas | grep -c INSTALLED          # 2
dce gw-a ip xfrm policy | grep -c 'dir out'              # 2
```

Variant (a) uses one pair of SAs for both networks; the kernel still needs one policy per selector pair. Variant (b) negotiates a separate SA pair per network, which is what equipment that supports only one selector pair per SA (many IKEv1 devices) requires.

**Why both gateways change:** in a policy-based VPN each side's selectors must cover the traffic, and the responder only accepts selectors inside its own configuration — so the new network must be added on both ends.

---

## Drill 2 — An on-demand tunnel

`cp -r examples/ex1 examples/d2`, then set `start_action = trap` in the child on **gw-a** (gw-b already has it).

```bash
bin/use d2
dce gw-a swanctl --list-sas                     # empty
dce gw-a swanctl --list-pols                    # a-to-b, TRAP, 10.1.0.0/24 === 10.2.0.0/24
dce -d gw-a sh -c 'timeout 15 ip xfrm monitor > /captures/d2-monitor.txt'
dce host-a ping -c5 10.2.0.10
cat captures/d2-monitor.txt | grep -A3 acquire
```

Typical result: the first ping (sometimes two) is lost. The first packet hits the trap policy, the kernel sends an **acquire** to charon and drops (or briefly queues) the packet while IKE_SA_INIT and IKE_AUTH run. Once the SAs are installed, the remaining pings pass.

---

## Drill 3 — Read the wire

```bash
bin/use ex1
bin/cap start gw-a d3 esp
dce host-a ping -c5 -s 1000 10.2.0.10
bin/cap stop gw-a
dce gw-a tshark -r /captures/d3.pcap -Y esp -T fields -e ip.src -e ip.dst -e esp.spi -e esp.sequence -e ip.len
dce gw-a swanctl --list-sas | grep -E ' in | out '
dce gw-b swanctl --list-sas | grep -E ' in | out '
```

Example table (your SPIs and sequence numbers will differ):

| Direction | SPI | First seq | Last seq | IP total length |
|---|---|---|---|---|
| gw-a → gw-b | 0xc5d6e7f8 | 1 | 5 | 1084 |
| gw-b → gw-a | 0xc1a2b3c4 | 1 | 5 | 1084 |

- gw-a's **out** SPI equals gw-b's **in** SPI because the SPI is chosen by the **receiver**: gw-b picked the SPI for traffic it receives and told gw-a during IKE_AUTH.
- Hand calculation for the 1028-byte inner packet (20 IP + 8 ICMP + 1000 data): 20 outer IP + 8 ESP header + 8 IV + 1028 payload + padding to a multiple of 4 including the 2-byte trailer (1028 + 2 = 1030 → 2 bytes padding) + 2 trailer + 16 ICV = 20 + 8 + 8 + 1028 + 2 + 2 + 16 = **1084**.

If your previous pings in the same SA already used sequence numbers, the first value is higher; it is per SA and per direction.

---

## Drill 4 — AH cannot cross NAT

`cp -r examples/ex5 examples/d4`, then in **both** children replace `esp_proposals = …` with `ah_proposals = sha256`.

```bash
bin/cap start nat-r d4 'udp port 500 or udp port 4500 or esp or ah'
bin/use d4
docker compose logs gw-c gw-b | grep -iE 'NAT|AH|NO_PROP|proposal|established'
dce host-c ping -c3 -W1 10.2.0.10
bin/cap stop nat-r
dce gw-b ip -s xfrm state
```

What you observe (strongSwan 6.0):

- The **IKE SA comes up**: IKE runs on UDP and NAT-T works.
- The **CHILD SA is not established**: AH cannot be UDP-encapsulated, so once NAT is detected an AH proposal cannot be used. The responder rejects it (`NO_PROPOSAL_CHOSEN` for the CHILD SA, or a log message that AH is not supported with NAT-T, depending on version).
- No AH traffic flows; pings fail.

If you force AH without NAT detection (for example on a path where the NAT also translated protocol 51), the receiver would drop every packet with an **integrity failure**: AH's ICV covers the outer source address, which the NAT changed from 192.168.50.10 to 198.51.100.30.

**Working alternative:** ESP with null encryption, `esp_proposals = null-sha256`. ESP does not authenticate the outer header, so it can be UDP-encapsulated:

```bash
sed -i '' 's/ah_proposals = sha256/esp_proposals = null-sha256/' examples/d4/*.conf
bin/cap start nat-r d4-null 'udp port 4500'
bin/use d4 && dce host-c ping -c3 10.2.0.10
bin/cap stop nat-r
```

Wireshark (with NULL ESP detection enabled) shows UDP 4500 → ESP → the inner ICMP packet in clear: integrity and origin authentication without encryption, through NAT.

---

## Drill 5 — Decrypt IKE_AUTH

After following How-to B8 on the Example 1 tunnel:

**IKE_AUTH request (gw-a → gw-b):** `IDi`, `IDr`, `AUTH`, `SA`, `TSi`, `TSr`, plus notifies such as `N(MOBIKE_SUP)`, `N(ADD_4_ADDR)`, `N(MULT_AUTH)`, `N(EAP_ONLY)`, `N(MSG_ID_SYN_SUP)` (the exact set depends on version).

**IKE_AUTH response (gw-b → gw-a):** `IDr`, `AUTH`, `SA`, `TSi`, `TSr`, plus notifies.

| Payload | Value |
|---|---|
| IDi | FQDN `gw-a.lab.test` |
| IDr | FQDN `gw-b.lab.test` (sent by the initiator as the identity it expects) |
| AUTH | Method 2: **Shared Key Message Integrity Code** |
| TSi | 10.1.0.0 – 10.1.0.255, all protocols and ports |
| TSr | 10.2.0.0 – 10.2.0.255, all protocols and ports |

Set `ike = 2` again in `lab/strongswan-lab.conf` and restart the gateway.

---

## Drill 6 — GRE over IPsec transport mode

`examples/d6/gw-a.sh`

```bash
#!/bin/sh
ip tunnel add gre1 mode gre local 198.51.100.10 remote 198.51.100.20 ttl 64
ip addr add 172.16.0.1/30 dev gre1
ip link set gre1 mtu 1400 up
ip route add 10.2.0.0/24 dev gre1
```

`examples/d6/gw-b.sh`

```bash
#!/bin/sh
ip tunnel add gre1 mode gre local 198.51.100.20 remote 198.51.100.10 ttl 64
ip addr add 172.16.0.2/30 dev gre1
ip link set gre1 mtu 1400 up
ip route add 10.1.0.0/24 dev gre1
```

`examples/d6/gw-a.conf`

```text
connections {
  gre-protect {
    version = 2
    local_addrs  = 198.51.100.10
    remote_addrs = 198.51.100.20
    proposals = aes256gcm16-prfsha384-ecp384
    local  { auth = psk  id = gw-a.lab.test }
    remote { auth = psk  id = gw-b.lab.test }
    children {
      gre {
        mode = transport
        local_ts  = 198.51.100.10/32[gre]
        remote_ts = 198.51.100.20/32[gre]
        esp_proposals = aes256gcm16-ecp384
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

`examples/d6/gw-b.conf`: mirror (swap addresses, identities and selectors; `start_action = trap`).

```bash
bin/use d6
dce gw-a swanctl --list-sas | grep -E 'TRANSPORT|/32'      # 198.51.100.10/32[gre] === 198.51.100.20/32[gre]
bin/cap start gw-a d6 'host 198.51.100.20'
dce host-a ping -c3 10.2.0.10
bin/cap stop gw-a
```

The capture shows the inner ICMP on lan-a, then on gre1 as GRE, and on the WAN only **ESP**. Remove the IPsec config (`bin/use` an empty folder with only the `.sh` files) and the WAN shows plain GRE with readable inner packets — the reason GRE alone is not enough across the internet.

**Why it is common:** GRE carries anything (multicast, routing protocols, non-IP payloads in some variants) and gives a simple routed interface; transport-mode ESP adds encryption with little overhead. Many SD-WAN and SSE site tunnels offer "GRE" and "IPsec" as options, and GRE-over-IPsec when both flexibility and encryption are needed.

---

## Drill 7 — Fix three broken tunnels

| Folder | Where to look | What you see | IKE SA | CHILD SA | Fix |
|---|---|---|---|---|---|
| `d7-a` proposal mismatch | gw-b logs | `received proposals: IKE:AES_GCM_16_256/PRF_HMAC_SHA2_384/ECP_384` / `configured proposals: IKE:AES_GCM_16_128/PRF_HMAC_SHA2_256/ECP_256` / `received proposals unacceptable`; gw-a logs `received NO_PROPOSAL_CHOSEN notify error` | No | No | Align `proposals` |
| `d7-b` identity mismatch | gw-b logs | `looking for peer configs matching 198.51.100.20[gw-b.lab.test]...198.51.100.10[gw-a.lab.test]` / `no matching peer config found`; gw-a receives `AUTHENTICATION_FAILED` | No | No | `remote.id` must be the identity the peer sends (`gw-a.lab.test`) |
| `d7-c` selector mismatch | gw-b logs | IKE SA established, then `no acceptable traffic selectors found`; gw-a logs `received TS_UNACCEPTABLE notify, no CHILD_SA built` | **Yes** | No | gw-b `remote_ts = 10.1.0.0/24` |

The pattern to remember: **proposal problems stop IKE_SA_INIT, identity and key problems stop IKE_AUTH, selector problems leave an IKE SA without a CHILD SA.**

---

## Drill 8 — Prove perfect forward secrecy

```bash
cp -r examples/ex1 examples/d8-nopfs && cp -r examples/ex1 examples/d8-pfs
# d8-nopfs: esp_proposals = aes256gcm16      (both gateways), rekey_time = 1m
# d8-pfs:   esp_proposals = aes256gcm16-ecp384 (both gateways), rekey_time = 1m
bin/use d8-nopfs; sleep 75; docker compose logs gw-a | grep -E 'CREATE_CHILD_SA (request|response)'
bin/use d8-pfs;   sleep 75; docker compose logs gw-a | grep -E 'CREATE_CHILD_SA (request|response)'
```

| Run | CREATE_CHILD_SA request |
|---|---|
| No PFS | `[ N(REKEY_SA) SA No TSi TSr ]` |
| PFS | `[ N(REKEY_SA) SA No KE TSi TSr ]` |

**What a PSK thief can do with recorded traffic:** The PSK only authenticates; it is not used to derive keys. The IKE SA keys come from the ecp384 exchange in IKE_SA_INIT, whose private values were discarded. So stealing the PSK later does **not** expose past traffic in either run.

The difference appears if the attacker obtains the **IKE SA's key material** (for example from a memory dump of a running gateway). Without PFS, every CHILD SA derived from that IKE SA's SK_d during its lifetime — up to 4 hours of traffic — can be decrypted. With PFS, each rekeyed CHILD SA used a fresh DH exchange, so only the CHILD SA whose keys were taken is exposed.

---

## Drill 9 — IKEv1 meets IKEv2

With gw-a `version = 2` and gw-b `version = 1`:

- gw-a sends IKE_SA_INIT (IKEv2). gw-b's daemon parses it but finds **no IKEv2 configuration** matching: `no IKE config found for 198.51.100.20...198.51.100.10, sending NO_PROPOSAL_CHOSEN`.
- gw-a logs `received NO_PROPOSAL_CHOSEN notify error`.
- The reverse (gw-b initiating IKEv1 to a v2-only gw-a) gives a similar `no IKE config found`. The exact wording varies between versions; the key is that the responder has no configuration for the IKE version it received.

Fix on gw-b: `version = 0` (accept IKEv1 or IKEv2 as responder; initiate with IKEv2). gw-b's proposals and identities must suit both versions, so use FQDN or IP identities consistently and a proposal both sides accept, for example `proposals = aes256-sha256-modp2048, aes256gcm16-prfsha384-ecp384`.

```bash
dce gw-a swanctl --list-sas | head -1       # IKEv2
```

**When in real life:** during a migration, a central gateway accepts both versions while remote sites are moved from IKEv1 to IKEv2 one by one. Remove `version = 0` when the last site has moved.

---

## Drill 10 — Hub and spoke

Tunnel A–B (Example 1) and tunnel C–B (Example 5) with wider selectors.

`examples/d10/gw-a.conf`: Example 1's gw-a file with `remote_ts = 10.2.0.0/24, 10.3.0.0/24`.

`examples/d10/gw-c.conf`: Example 5's gw-c file with `remote_ts = 10.2.0.0/24, 10.1.0.0/24`.

`examples/d10/gw-b.conf`: **both** connections in one file:

```text
connections {
  site-b-a {
    version = 2
    local_addrs  = 198.51.100.20
    remote_addrs = 198.51.100.10
    proposals = aes256gcm16-prfsha384-ecp384
    local  { auth = psk  id = gw-b.lab.test }
    remote { auth = psk  id = gw-a.lab.test }
    children {
      b-to-a {
        local_ts  = 10.2.0.0/24, 10.3.0.0/24
        remote_ts = 10.1.0.0/24
        esp_proposals = aes256gcm16-ecp384
        start_action = trap
      }
    }
  }
  branch-c {
    version = 2
    local_addrs = 198.51.100.20
    proposals = aes256gcm16-prfsha384-ecp384
    local  { auth = psk  id = gw-b.lab.test }
    remote { auth = psk  id = gw-c.lab.test }
    children {
      b-to-c {
        local_ts  = 10.2.0.0/24, 10.1.0.0/24
        remote_ts = 10.3.0.0/24
        esp_proposals = aes256gcm16-ecp384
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
  ike-b-c {
    id-b = gw-b.lab.test
    id-c = gw-c.lab.test
    secret = "lab-only-psk-b-c-91e0aa"
  }
}
```

```bash
bin/use d10
dce host-c ping -c3 10.1.0.10
dce host-a ping -c3 10.3.0.10
```

| Tunnel end | local_ts | remote_ts | Grew? |
|---|---|---|---|
| gw-a (to B) | 10.1.0.0/24 | 10.2.0.0/24, **10.3.0.0/24** | Yes |
| gw-b (to A) | 10.2.0.0/24, **10.3.0.0/24** | 10.1.0.0/24 | Yes |
| gw-b (to C) | 10.2.0.0/24, **10.1.0.0/24** | 10.3.0.0/24 | Yes |
| gw-c (to B) | 10.3.0.0/24 | 10.2.0.0/24, **10.1.0.0/24** | Yes |

Every tunnel's selectors must include every network that transits it. With many spokes this grows quickly — one reason hubs usually use route-based tunnels.

---

## Drill 11 — BGP over a route-based tunnel

`cp -r examples/ex6 examples/d11` and replace the setup scripts. FRR daemon paths and options can differ between FRR versions; if a daemon does not start, check `apk info -L frr | grep /usr/lib/frr` and `bgpd --help`.

`examples/d11/gw-a.sh`

```bash
#!/bin/sh
WAN_IF=$(ip -o route get 198.51.100.20 | sed -n 's/.* dev \([^ ]*\).*/\1/p')
ip link add ipsec-ab type xfrm dev "$WAN_IF" if_id 42
ip addr add 169.254.10.1/30 dev ipsec-ab
ip link set ipsec-ab mtu 1400 up
cat > /etc/strongswan.d/zz-example.conf <<'EOF'
charon { install_routes = no }
EOF

mkdir -p /var/run/frr && chown frr:frr /var/run/frr
cat > /etc/frr/frr.conf <<'EOF'
frr defaults traditional
hostname gw-a
router bgp 65001
 bgp router-id 169.254.10.1
 no bgp ebgp-requires-policy
 neighbor 169.254.10.2 remote-as 65002
 address-family ipv4 unicast
  network 10.1.0.0/24
 exit-address-family
EOF
/usr/lib/frr/zebra -d -A 127.0.0.1 -f /etc/frr/frr.conf
/usr/lib/frr/bgpd  -d -A 127.0.0.1 -f /etc/frr/frr.conf
```

`examples/d11/gw-b.sh`: the same with `ipsec-ba`, 169.254.10.2, the extra `ip addr add 10.22.0.1/24 dev lo`, and:

```text
hostname gw-b
router bgp 65002
 bgp router-id 169.254.10.2
 no bgp ebgp-requires-policy
 neighbor 169.254.10.1 remote-as 65001
 address-family ipv4 unicast
  network 10.2.0.0/24
  network 10.22.0.0/24
 exit-address-family
```

The `.conf` files stay as in Example 6.

```bash
bin/use d11
sleep 10
dce gw-a vtysh -c 'show ip bgp summary'          # neighbor 169.254.10.2 ... state/PfxRcd = 2
dce gw-a ip route | grep -E '10\.2|10\.22'       # proto bgp via 169.254.10.2 dev ipsec-ab
dce host-a ping -c2 10.22.0.1
```

Add a network on gw-b without touching gw-a:

```bash
dce gw-b ip addr add 10.33.0.1/24 dev lo
dce gw-b vtysh -c 'conf t' -c 'router bgp 65002' -c 'address-family ipv4 unicast' -c 'network 10.33.0.0/24'
sleep 3; dce host-a ping -c2 10.33.0.1
```

The BGP session itself runs inside the tunnel (TCP 179 between the 169.254 addresses), so it is encrypted. If the tunnel goes down, BGP withdraws the routes — the basis of automatic failover in cloud VPNs and SD-WAN.

---

## Drill 12 — Policy-based versus route-based, measured

Setup scripts add the extra networks (`ip addr add … dev lo`) on each gateway.

**(a) Policy-based** — one child per network pair (the most interoperable form): 3 × 3 = 9 children on each side, or one child with three selectors on each side (`local_ts = 10.1.0.0/24, 10.11.0.0/24, 10.12.0.0/24`).

**(b) Route-based** — Example 6 plus routes for the extra networks.

Representative results:

| | Policy-based, one child per pair | Policy-based, one child, 3+3 selectors | Route-based |
|---|---|---|---|
| CHILD SAs | 9 | 1 | 1 |
| `ip xfrm policy` entries on gw-a | 27 (out/in/fwd × 9) | 27 | 3 |
| Changes to add a 7th network on site B | New children (or selectors) on **both** gateways | New selector on **both** gateways | One route on gw-a (none with BGP) |

**Recommendation for 50 branches:** use route-based tunnels with dynamic routing (BGP) from every branch to two hubs or PoPs. Policy-based tunnels scale badly because every new network changes selectors at both ends and multiplies SAs and policies.

---

## Drill 13 — Full tunnel for the road warrior

`cp -r examples/ex7 examples/d13`, then:

- `rw.conf` child: `remote_ts = 0.0.0.0/0`
- `gw-b.conf` child: `local_ts = 0.0.0.0/0`

`examples/d13/gw-b.sh` — NAT the clients' virtual IPs when they leave towards "the internet":

```bash
#!/bin/sh
WAN_IF=$(ip -o route get 198.51.100.10 | sed -n 's/.* dev \([^ ]*\).*/\1/p')
iptables -t nat -A POSTROUTING -s 10.99.0.0/24 -o "$WAN_IF" -m policy --dir out --pol none -j MASQUERADE
```

```bash
bin/use d13
bin/cap start nat-r d13 'host 192.168.50.20'
dce rw ping -c3 198.51.100.10
bin/cap stop nat-r
```

The capture on nat-r shows only UDP 4500 between rw and gw-b. gw-a sees the pings coming from 198.51.100.20.

- **Why gw-b needs NAT:** the client's source address is its virtual IP 10.99.0.x. gw-a (the "internet") has no route back to 10.99.0.0/24, so gw-b translates it to its own public address. `--pol none` excludes traffic that is itself going into an IPsec tunnel.
- **Why IKE still works:** strongSwan installs bypass policies for its own IKE sockets, and the kernel never re-encrypts ESP packets it has just produced. The client also keeps a specific route to the gateway's public address outside the tunnel.

---

## Drill 14 — Username and password with EAP

Check the plugin first: `dce gw-b swanctl --stats | grep -o 'eap-mschapv2'` (also look for `md4`, which MSCHAPv2 needs).

`examples/d14/gw-b.conf` — Example 7's file with a new `remote` section and a secret:

```text
    remote {
      auth = eap-mschapv2
      eap_id = %any
    }
...
secrets {
  eap-carol {
    id = carol
    secret = "lab-only-carol-pass"
  }
}
```

`examples/d14/rw.conf` — Example 7's file with a new `local` section (no certificate):

```text
    local {
      auth = eap-mschapv2
      eap_id = carol
    }
...
secrets {
  eap-carol {
    id = carol
    secret = "lab-only-carol-pass"
  }
}
```

The client still needs `caCert.pem` in `nodes/rw/x509ca/` to verify the gateway.

```bash
bin/use d14
dce gw-b swanctl --list-sas | grep -E "remote|EAP"     # remote ... EAP: 'carol'
```

Wrong password: change the client's secret and rerun. gw-b logs `EAP method EAP_MSCHAPV2 failed for peer …` and the client (rw) logs `received AUTHENTICATION_FAILED notify error`.

**Why the gateway cannot use EAP:** in IKEv2, EAP is only defined for the initiator (client) side; the responder must authenticate with a signature or PSK in its AUTH payload. That is also good security: the client verifies the gateway's certificate before sending any password-derived data.

If `eap-mschapv2` is not available in your build, `eap-md5` works the same way for the lab, but it is not key-generating and must never be used in production.

---

## Drill 15 — Find and fix a PMTU black hole

```bash
bin/use ex1
dce gw-a iptables -A OUTPUT -p icmp --icmp-type fragmentation-needed -j DROP
dce host-a ping -c2 10.2.0.10                           # works
dce host-a ping -c2 -W2 -M do -s 1472 10.2.0.10         # silence: no reply, no error
dce -d host-b iperf3 -s
dce host-a iperf3 -c 10.2.0.10 -t 5                     # 0 bits/sec or stalls
```

Find the largest working DF ping:

```bash
for s in 1472 1450 1440 1430 1420 1410; do
  dce host-a ping -c1 -W1 -M do -s $s 10.2.0.10 >/dev/null && echo "ok $s" || echo "lost $s"
done
```

Typical result: 1410 passes, 1420 is lost. A 1410-byte ICMP payload makes a 1438-byte inner packet; 1438 + 20 (outer IP) + 8 (ESP) + 8 (IV) + 2 (pad, so 1440 is a multiple of 4) + 2 (trailer) + 16 (ICV) = 1494, which fits in 1500 — the overhead is about 56–62 bytes.

Fix with MSS clamping on gw-a, without removing the ICMP block:

```bash
dce gw-a iptables -t mangle -A FORWARD -p tcp --tcp-flags SYN,RST SYN -j TCPMSS --set-mss 1360
dce host-a iperf3 -c 10.2.0.10 -t 5                     # now transfers
```

MSS clamping rewrites the TCP handshake so neither end sends segments larger than 1360 bytes (1400-byte packets). It only affects **TCP**; the DF ping still fails because ICMP has no MSS and the gateway's "fragmentation needed" message is still dropped. Production gateways should clamp MSS **and** allow ICMP type 3 code 4.

---

## Drill 16 — A crypto policy

| Item | Policy |
|---|---|
| IKE version | IKEv2 only |
| IKE encryption | AES-256-GCM-16 (preferred), AES-128-GCM-16, ChaCha20-Poly1305 |
| IKE PRF | HMAC-SHA-384, HMAC-SHA-256 |
| DH groups | ecp384, x25519, ecp256; hybrid `x25519-ke1_mlkem768` preferred where both peers support it |
| ESP | AES-256-GCM-16, AES-128-GCM-16, ChaCha20-Poly1305 |
| PFS | Required (DH group in every ESP proposal) |
| Lifetimes | IKE rekey 4 h, CHILD rekey 1 h |
| Forbidden | IKEv1, Aggressive Mode, DES, 3DES, MD5, SHA-1, DH groups 1/2/5/22–24, AES-GCM with 8/12-byte ICV, AH, ESP-NULL |

`gw-b` proposals (Example 1 file, adjusted):

```text
    proposals = aes256gcm16-prfsha384-x25519-ke1_mlkem768, aes256gcm16-prfsha384-ecp384, aes128gcm16-prfsha256-x25519, chacha20poly1305-prfsha256-x25519
    ...
        esp_proposals = aes256gcm16-x25519-ke1_mlkem768, aes256gcm16-ecp384, aes128gcm16-x25519, chacha20poly1305-x25519
```

(Without ML-KEM support, drop the first entry of each list.)

Tests:

1. Legacy peer: gw-a with `proposals = aes128-sha1-modp1024` → gw-b logs `received proposals unacceptable`, gw-a receives `NO_PROPOSAL_CHOSEN`.
2. Modern peer with the same lists → `swanctl --list-sas` shows `AES_GCM_16-256/PRF_HMAC_SHA2_384/CURVE_25519/KE1_ML_KEM_768` (hybrid chosen because it is first in both lists).
3. Classic-only modern peer (`aes256gcm16-prfsha384-ecp384`) → connects with `ECP_384`.

---

## Capstone — A branch with two points of presence

### Design

| Tunnel | Ends | Interfaces (if_id) | Inner addresses |
|---|---|---|---|
| A–B (PoP interconnect) | gw-a ↔ gw-b | ipsec-ab (42) / ipsec-ba (42) | 169.254.10.1/2 |
| C–A (primary) | gw-c ↔ gw-a | ipsec-ca (1) / ipsec-ac (43) | 169.254.20.1/2 |
| C–B (secondary) | gw-c ↔ gw-b | ipsec-cb (2) / ipsec-bc (43) | 169.254.30.1/2 |

Routing on gw-c: `10.0.0.0/8 dev ipsec-cb metric 20` always present (backup); `10.0.0.0/8 dev ipsec-ca metric 10` added by the updown script when the C–A CHILD SA is up and removed when it goes down. The connected route for 10.3.0.0/24 is more specific, so local traffic stays local.

### Setup scripts

`examples/capstone/gw-c.sh`

```bash
#!/bin/sh
WAN_IF=$(ip -o route get 198.51.100.10 | sed -n 's/.* dev \([^ ]*\).*/\1/p')
ip link add ipsec-ca type xfrm dev "$WAN_IF" if_id 1
ip link add ipsec-cb type xfrm dev "$WAN_IF" if_id 2
ip addr add 169.254.20.1/30 dev ipsec-ca
ip addr add 169.254.30.1/30 dev ipsec-cb
ip link set ipsec-ca mtu 1400 up
ip link set ipsec-cb mtu 1400 up
ip route add 10.0.0.0/8 dev ipsec-cb metric 20
iptables -t mangle -A FORWARD -p tcp --tcp-flags SYN,RST SYN -j TCPMSS --set-mss 1300

cat > /usr/local/bin/updown-primary.sh <<'EOF'
#!/bin/sh
case "$PLUTO_VERB" in
  up-client)   ip route replace 10.0.0.0/8 dev ipsec-ca metric 10 ;;
  down-client) ip route del 10.0.0.0/8 dev ipsec-ca metric 10 2>/dev/null ;;
esac
EOF
chmod +x /usr/local/bin/updown-primary.sh

cat > /etc/strongswan.d/zz-example.conf <<'EOF'
charon { install_routes = no }
EOF
```

`examples/capstone/gw-a.sh`

```bash
#!/bin/sh
WAN_IF=$(ip -o route get 198.51.100.20 | sed -n 's/.* dev \([^ ]*\).*/\1/p')
ip link add ipsec-ab type xfrm dev "$WAN_IF" if_id 42
ip link add ipsec-ac type xfrm dev "$WAN_IF" if_id 43
ip addr add 169.254.10.1/30 dev ipsec-ab
ip addr add 169.254.20.2/30 dev ipsec-ac
ip link set ipsec-ab mtu 1400 up
ip link set ipsec-ac mtu 1400 up
ip route add 10.2.0.0/24 dev ipsec-ab
ip route add 10.3.0.0/24 dev ipsec-ac
cat > /etc/strongswan.d/zz-example.conf <<'EOF'
charon { install_routes = no }
EOF
```

`examples/capstone/gw-b.sh`

```bash
#!/bin/sh
WAN_IF=$(ip -o route get 198.51.100.10 | sed -n 's/.* dev \([^ ]*\).*/\1/p')
ip link add ipsec-ba type xfrm dev "$WAN_IF" if_id 42
ip link add ipsec-bc type xfrm dev "$WAN_IF" if_id 43
ip addr add 169.254.10.2/30 dev ipsec-ba
ip addr add 169.254.30.2/30 dev ipsec-bc
ip link set ipsec-ba mtu 1400 up
ip link set ipsec-bc mtu 1400 up
ip route add 10.1.0.0/24 dev ipsec-ba
ip route add 10.3.0.0/24 dev ipsec-bc
cat > /etc/strongswan.d/zz-example.conf <<'EOF'
charon { install_routes = no }
EOF
```

### strongSwan configuration

`examples/capstone/gw-c.conf`

```text
connections {
  to-pop-a {
    version = 2
    remote_addrs = 198.51.100.10
    proposals = aes256gcm16-prfsha384-ecp384
    dpd_delay = 5s
    keyingtries = 0                       # retry forever
    local  { auth = psk  id = gw-c.lab.test }
    remote { auth = psk  id = gw-a.lab.test }
    children {
      primary {
        local_ts  = 0.0.0.0/0
        remote_ts = 0.0.0.0/0
        if_id_in  = 1
        if_id_out = 1
        esp_proposals = aes256gcm16-ecp384
        updown = /usr/local/bin/updown-primary.sh
        dpd_action = restart
        start_action = start
      }
    }
  }
  to-pop-b {
    version = 2
    remote_addrs = 198.51.100.20
    proposals = aes256gcm16-prfsha384-ecp384
    dpd_delay = 5s
    keyingtries = 0
    local  { auth = psk  id = gw-c.lab.test }
    remote { auth = psk  id = gw-b.lab.test }
    children {
      secondary {
        local_ts  = 0.0.0.0/0
        remote_ts = 0.0.0.0/0
        if_id_in  = 2
        if_id_out = 2
        esp_proposals = aes256gcm16-ecp384
        dpd_action = restart
        start_action = start
      }
    }
  }
}
secrets {
  ike-a-c {
    id-a = gw-a.lab.test
    id-c = gw-c.lab.test
    secret = "lab-only-psk-a-c-5d20f1"
  }
  ike-b-c {
    id-b = gw-b.lab.test
    id-c = gw-c.lab.test
    secret = "lab-only-psk-b-c-91e0aa"
  }
}
```

`examples/capstone/gw-a.conf` — the Example 6 connection (if_id 42) plus a responder for the branch:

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
  branch-c {
    version = 2
    local_addrs = 198.51.100.10
    proposals = aes256gcm16-prfsha384-ecp384
    dpd_delay = 10s
    local  { auth = psk  id = gw-a.lab.test }
    remote { auth = psk  id = gw-c.lab.test }
    children {
      branch {
        local_ts  = 0.0.0.0/0
        remote_ts = 0.0.0.0/0
        if_id_in  = 43
        if_id_out = 43
        esp_proposals = aes256gcm16-ecp384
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
  ike-a-c {
    id-a = gw-a.lab.test
    id-c = gw-c.lab.test
    secret = "lab-only-psk-a-c-5d20f1"
  }
}
```

`examples/capstone/gw-b.conf` — the mirror: Example 6's gw-b connection (if_id 42, `start_action = trap`) plus `branch-c` with `if_id_in/out = 43`, identity `gw-b.lab.test`, secrets `ike-site-a-b` and `ike-b-c`.

### Test

```bash
bin/use capstone
sleep 5
dce gw-c swanctl --list-sas | grep -E 'ESTABLISHED|INSTALLED'
dce gw-c ip route | grep 10.0.0.0                 # metric 10 via ipsec-ca and metric 20 via ipsec-cb
dce host-c ping 10.2.0.10                          # leave running in this terminal
```

In a second terminal:

```bash
docker compose pause gw-a
watch -n2 "docker compose exec -T gw-c ip route | grep 10.0.0.0"   # metric 10 route disappears
docker compose unpause gw-a                         # after the failover is confirmed
```

Expected: pings stop for roughly 15–25 seconds (DPD interval plus three retransmissions), then continue through gw-b. After unpause, the C–A tunnel is re-established (`keyingtries = 0`), the updown script adds the metric-10 route back, and traffic returns to gw-a.

### Design note (outline)

- **Topology and parameters** as in the tables above; PSKs unique per tunnel.
- **Failover sequence:** DPD detects the dead PoP → CHILD SA deleted → updown removes the primary route → kernel uses the metric-20 route → traffic flows via the secondary PoP; return traffic from site B uses gw-b's route to 10.3.0.0/24 via ipsec-bc.
- **Known limitation:** while gw-a is up, replies from host-b take the shorter path gw-b → gw-c (asymmetric routing). This works because rp_filter is off, but stateful firewalls on the path would need care.
- **For production:** use BGP over the tunnels (Drill 11) with AS-path prepending or local preference for primary/secondary instead of updown scripts; certificates instead of PSKs; monitoring on tunnel state and DPD events; and test PoP maintenance regularly.
