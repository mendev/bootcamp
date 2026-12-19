# Module 2 — Lab Setup (Apple Silicon Mac, containers only)

The whole lab runs on your Mac in containers. No cloud account is needed and nothing costs money.

You build a small "internet" with three sites, a NAT router and a road-warrior laptop, all as Alpine Linux containers running **strongSwan**. The Linux kernel inside your Docker runtime's virtual machine does the actual IPsec work (XFRM), exactly as on a real Linux gateway.

```text
                       wan 198.51.100.0/24  ("the internet")
   ┌─────────────────────────┬──────────────────────────┬──────────────────────┐
   │ .10                     │ .20                      │ .30                  │
 ┌─┴────┐                  ┌─┴────┐                   ┌─┴─────┐
 │ gw-a │                  │ gw-b │                   │ nat-r │  masquerades home → wan
 └─┬────┘                  └─┬────┘                   └─┬─────┘
   │ 10.1.0.1                │ 10.2.0.1                 │ 192.168.50.1
 lan-a 10.1.0.0/24         lan-b 10.2.0.0/24          home 192.168.50.0/24
   │                         │                    ┌─────┴──────────┐
 host-a 10.1.0.10          host-b 10.2.0.10       │ .10            │ .20
                                                ┌─┴────┐        ┌──┴─┐
                                                │ gw-c │        │ rw │  road warrior
                                                └─┬────┘        └────┘
                                                  │ 10.3.0.1
                                                lan-c 10.3.0.0/24
                                                  │
                                                host-c 10.3.0.10
```

| Node | Role | Addresses |
|---|---|---|
| `gw-a` | Site A security gateway | wan 198.51.100.10, lan-a 10.1.0.1 |
| `gw-b` | Site B security gateway; also the remote-access server | wan 198.51.100.20, lan-b 10.2.0.1 |
| `gw-c` | Branch gateway **behind NAT** | home 192.168.50.10, lan-c 10.3.0.1 |
| `nat-r` | Home/carrier NAT router | wan 198.51.100.30, home 192.168.50.1 |
| `rw` | Road-warrior client behind NAT | home 192.168.50.20 |
| `host-a`, `host-b`, `host-c` | Machines on each site's LAN | 10.1.0.10, 10.2.0.10, 10.3.0.10 |

The addresses come from ranges reserved for documentation (198.51.100.0/24) and private use, so nothing collides with real networks.

---

## 2.1 Tools on the Mac

```bash
brew install git jq
brew install --cask wireshark-app       # Wireshark.app + tshark
```

You also need a **Docker runtime**. OrbStack (recommended on Apple Silicon) or Docker Desktop both work, provided the kernel they use supports IPsec — the preflight check in 2.2 tells you.

```bash
docker version --format '{{.Server.Version}}'
docker compose version
```

Packet captures are written by `tcpdump` inside the containers into a folder on your Mac, so Wireshark needs no special capture permissions.

---

## 2.2 Preflight: does your Docker kernel support IPsec?

IPsec runs in the Linux kernel of the Docker runtime's VM, not in macOS. Before building anything, check that the kernel has the pieces this course uses: ESP, AH, XFRM interfaces and GRE.

```bash
docker run --rm --cap-add NET_ADMIN alpine:3.24 sh -c '
  apk add -q iproute2 >/dev/null
  K=0x0102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f2021222324
  ip xfrm state add src 192.0.2.1 dst 192.0.2.2 proto esp spi 0x100 mode tunnel \
     aead "rfc4106(gcm(aes))" $K 128 && echo "ESP tunnel:       OK"
  ip xfrm state add src 192.0.2.1 dst 192.0.2.2 proto esp spi 0x101 mode transport \
     aead "rfc4106(gcm(aes))" $K 128 && echo "ESP transport:    OK"
  ip xfrm state add src 192.0.2.1 dst 192.0.2.2 proto ah spi 0x102 mode tunnel \
     auth "hmac(sha256)" 0x0102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f20 && echo "AH:               OK"
  ip link add xfrm-test type xfrm dev eth0 if_id 99 && echo "XFRM interface:   OK"
  ip link add gre-test type gre local 192.0.2.1 remote 192.0.2.2 && echo "GRE:              OK"
  uname -r'
```

Expected: five `OK` lines and the kernel version.

| Result | What to do |
|---|---|
| All OK | Continue |
| ESP fails | IPsec is not available in this runtime. Switch runtime (OrbStack ↔ Docker Desktop) and run the check again |
| Only AH fails | Continue; skip the AH parts of Example 2 and Drill 4 |
| Only XFRM interface fails | Continue; skip Example 6, Drill 11, Drill 12 and the capstone, or switch runtime |
| Only GRE fails | Continue; skip Drill 6 |

If no Docker runtime passes, a Linux VM with a standard distribution kernel works: for example an Ubuntu VM in UTM or Lima, with Docker installed inside it, and this lab run there. The commands in the course stay the same.

---

## 2.3 Create the lab repository

```bash
mkdir -p ~/ipsec-lab && cd ~/ipsec-lab
git init
mkdir -p lab bin captures examples
for n in gw-a gw-b gw-c rw; do mkdir -p nodes/$n/{conf.d,x509,x509ca,private}; done
touch captures/.gitkeep
```

Target layout:

```text
ipsec-lab/
├── compose.yaml            # the topology
├── lab/
│   ├── Dockerfile          # one image for every node
│   ├── entrypoint.sh       # routes, NAT, starts strongSwan
│   └── strongswan-lab.conf # logging and timers for the lab
├── bin/
│   ├── use                 # activate an example's configs
│   └── cap                 # start/stop packet captures
├── nodes/<node>/           # mounted as /etc/swanctl on each strongSwan node
│   ├── swanctl.conf        # includes conf.d/*.conf
│   ├── conf.d/active.conf  # written by bin/use
│   ├── x509/ x509ca/ private/   # certificates and keys (Example 7)
├── examples/exN/<node>.conf     # your configs, one folder per example or drill
└── captures/               # pcap files, opened in Wireshark on the Mac
```

### `lab/Dockerfile`

```dockerfile
FROM alpine:3.24
# strongSwan 6.0.x on Alpine 3.24 (IKEv1 still available; see note in 2.9)
RUN apk add --no-cache strongswan iproute2 iptables tcpdump tshark \
        iputils iperf3 curl bash frr
COPY entrypoint.sh /usr/local/bin/entrypoint.sh
RUN chmod +x /usr/local/bin/entrypoint.sh
ENTRYPOINT ["/usr/local/bin/entrypoint.sh"]
```

### `lab/entrypoint.sh`

```bash
#!/bin/bash
# Lab node start-up: default route, NAT, optional setup script, strongSwan.
set -u

if [ -n "${DEFAULT_GW:-}" ]; then
  ip route replace default via "$DEFAULT_GW"
fi

if [ "${ROLE:-host}" = "nat" ]; then
  WAN_IF=$(ip -o route get 198.51.100.20 | sed -n 's/.* dev \([^ ]*\).*/\1/p')
  iptables -t nat -A POSTROUTING -s 192.168.50.0/24 -o "$WAN_IF" -j MASQUERADE
fi

if [ "${ROLE:-host}" = "swan" ]; then
  ip xfrm state flush
  ip xfrm policy flush
  # Example-specific setup (XFRM interfaces, routes, MSS clamping, extra strongSwan
  # settings in /etc/strongswan.d/zz-example.conf) written by bin/use
  rm -f /etc/strongswan.d/zz-example.conf
  [ -x /etc/swanctl/setup.sh ] && /etc/swanctl/setup.sh

  for p in /usr/libexec/ipsec/charon /usr/lib/ipsec/charon \
           /usr/libexec/strongswan/charon /usr/lib/strongswan/charon; do
    [ -x "$p" ] && CHARON="$p" && break
  done
  "${CHARON:?charon binary not found}" &
  CHARON_PID=$!

  for i in $(seq 1 20); do swanctl --stats >/dev/null 2>&1 && break; sleep 0.5; done
  swanctl --load-all
  wait "$CHARON_PID"
else
  exec sleep infinity
fi
```

### `lab/strongswan-lab.conf`

```text
# Mounted as /etc/strongswan.d/zz-lab.conf on every strongSwan node.
charon {
  # Log to the container's stdout: read with "docker compose logs -f gw-a"
  filelog {
    stdout {
      time_format = %H:%M:%S
      ike_name = yes
      default = 1
      ike = 2
      cfg = 2
      knl = 1
    }
  }
  # Faster failure detection than production defaults, so labs do not wait minutes
  retransmit_tries = 3
  retransmit_timeout = 2.0
  retransmit_base = 1.5
}
```

> **Log levels.** `ike = 2` shows every exchange and payload list. Level 4 also prints key material (needed once, in How-to B8) — never use it in production.

### `compose.yaml`

```yaml
name: ipsec-lab

x-node: &node
  build: ./lab
  image: ipsec-lab:1
  init: true
  cap_add: [NET_ADMIN, NET_RAW]

x-router-sysctls: &router-sysctls
  net.ipv4.ip_forward: "1"
  net.ipv4.conf.all.rp_filter: "0"
  net.ipv4.conf.default.rp_filter: "0"
  net.ipv4.conf.all.send_redirects: "0"

services:
  gw-a:
    <<: *node
    hostname: gw-a
    environment: { ROLE: swan }
    sysctls: *router-sysctls
    volumes:
      - ./captures:/captures
      - ./lab/strongswan-lab.conf:/etc/strongswan.d/zz-lab.conf:ro
      - ./nodes/gw-a:/etc/swanctl
    networks:
      wan:   { ipv4_address: 198.51.100.10 }
      lan-a: { ipv4_address: 10.1.0.1 }

  gw-b:
    <<: *node
    hostname: gw-b
    environment: { ROLE: swan }
    sysctls: *router-sysctls
    volumes:
      - ./captures:/captures
      - ./lab/strongswan-lab.conf:/etc/strongswan.d/zz-lab.conf:ro
      - ./nodes/gw-b:/etc/swanctl
    networks:
      wan:   { ipv4_address: 198.51.100.20 }
      lan-b: { ipv4_address: 10.2.0.1 }

  gw-c:
    <<: *node
    hostname: gw-c
    environment: { ROLE: swan, DEFAULT_GW: 192.168.50.1 }
    sysctls: *router-sysctls
    volumes:
      - ./captures:/captures
      - ./lab/strongswan-lab.conf:/etc/strongswan.d/zz-lab.conf:ro
      - ./nodes/gw-c:/etc/swanctl
    networks:
      home:  { ipv4_address: 192.168.50.10 }
      lan-c: { ipv4_address: 10.3.0.1 }

  rw:
    <<: *node
    hostname: rw
    environment: { ROLE: swan, DEFAULT_GW: 192.168.50.1 }
    volumes:
      - ./captures:/captures
      - ./lab/strongswan-lab.conf:/etc/strongswan.d/zz-lab.conf:ro
      - ./nodes/rw:/etc/swanctl
    networks:
      home: { ipv4_address: 192.168.50.20 }

  nat-r:
    <<: *node
    hostname: nat-r
    environment: { ROLE: nat }
    sysctls: *router-sysctls
    volumes: [ "./captures:/captures" ]
    networks:
      wan:  { ipv4_address: 198.51.100.30 }
      home: { ipv4_address: 192.168.50.1 }

  host-a:
    <<: *node
    hostname: host-a
    environment: { ROLE: host, DEFAULT_GW: 10.1.0.1 }
    networks:
      lan-a: { ipv4_address: 10.1.0.10 }

  host-b:
    <<: *node
    hostname: host-b
    environment: { ROLE: host, DEFAULT_GW: 10.2.0.1 }
    networks:
      lan-b: { ipv4_address: 10.2.0.10 }

  host-c:
    <<: *node
    hostname: host-c
    environment: { ROLE: host, DEFAULT_GW: 10.3.0.1 }
    networks:
      lan-c: { ipv4_address: 10.3.0.10 }

networks:
  wan:
    internal: true
    ipam: { config: [ { subnet: 198.51.100.0/24, gateway: 198.51.100.254 } ] }
  home:
    internal: true
    ipam: { config: [ { subnet: 192.168.50.0/24, gateway: 192.168.50.254 } ] }
  lan-a:
    internal: true
    ipam: { config: [ { subnet: 10.1.0.0/24, gateway: 10.1.0.254 } ] }
  lan-b:
    internal: true
    ipam: { config: [ { subnet: 10.2.0.0/24, gateway: 10.2.0.254 } ] }
  lan-c:
    internal: true
    ipam: { config: [ { subnet: 10.3.0.0/24, gateway: 10.3.0.254 } ] }
```

Notes:

- Every network is **internal**, so the only paths between sites are the ones you build. Docker keeps `.254` of each subnet for its own bridge; the lab never uses it.
- YAML anchors replace lists instead of merging them, so each strongSwan node lists its volumes in full.
- `init: true` lets `docker compose stop` shut nodes down cleanly.

### `nodes/<node>/swanctl.conf` (same file on gw-a, gw-b, gw-c and rw)

```bash
for n in gw-a gw-b gw-c rw; do echo 'include conf.d/*.conf' > nodes/$n/swanctl.conf; done
```

### `bin/use`

Each example keeps its configuration in `examples/<name>/<node>.conf` (and optionally `<node>.sh` for setup commands). `bin/use` activates one example on all strongSwan nodes and restarts them, which also clears all SAs.

```bash
#!/usr/bin/env bash
# usage: bin/use <example-folder>     e.g. bin/use ex1
set -euo pipefail
cd "$(dirname "$0")/.."
ex="${1:?usage: bin/use <example-folder>}"
[ -d "examples/$ex" ] || { echo "no such folder: examples/$ex"; exit 1; }

for n in gw-a gw-b gw-c rw; do
  rm -f "nodes/$n/conf.d/active.conf" "nodes/$n/setup.sh"
  [ -f "examples/$ex/$n.conf" ] && cp "examples/$ex/$n.conf" "nodes/$n/conf.d/active.conf"
  [ -f "examples/$ex/$n.sh" ]   && install -m 0755 "examples/$ex/$n.sh" "nodes/$n/setup.sh"
done
docker compose restart gw-a gw-b gw-c rw >/dev/null
sleep 2
echo "active example: $ex"
for n in gw-a gw-b gw-c rw; do
  printf '%-5s ' "$n"; docker compose exec -T "$n" swanctl --list-conns 2>/dev/null | grep -E '^[^ ].*:' | cut -d: -f1 | tr '\n' ' '; echo
done
```

### `bin/cap`

```bash
#!/usr/bin/env bash
# usage: bin/cap start <node> <name> [tcpdump filter...]
#        bin/cap stop  <node>
set -euo pipefail
cd "$(dirname "$0")/.."
case "${1:-}" in
  start)
    node=$2; name=$3; shift 3
    docker compose exec -d "$node" sh -c "tcpdump -i any -U -s0 -w /captures/$name.pcap $* >/dev/null 2>&1"
    echo "capturing on $node -> captures/$name.pcap" ;;
  stop)
    docker compose exec "$2" pkill tcpdump || true
    sleep 1; ls -l captures/*.pcap ;;
  *) echo "usage: bin/cap start <node> <name> [filter] | bin/cap stop <node>"; exit 1 ;;
esac
```

```bash
chmod +x lab/entrypoint.sh bin/use bin/cap
```

### `.gitignore`

```text
captures/*.pcap
nodes/*/private/
```

Private keys stay out of Git even though they are lab keys — the habit matters.

---

## 2.4 Build and start

```bash
docker compose up -d --build
docker compose ps
mkdir -p examples/empty && bin/use empty
```

A shell alias saves typing:

```bash
echo "alias dce='docker compose exec'" >> ~/.zshrc && source ~/.zshrc
```

From now on, `dce gw-a swanctl --list-sas` runs `swanctl` on gw-a, and `dce host-a ping 10.2.0.10` pings from host-a.

---

## 2.5 Smoke test

```bash
dce gw-a swanctl --version                 # strongSwan swanctl 6.0.x
dce gw-a swanctl --list-algs | grep -iE 'aes.*gcm|x25519|mlkem' | head
dce host-a ping -c2 10.1.0.1               # LAN to its gateway: works
dce gw-a  ping -c2 198.51.100.20           # gateway to gateway over "the internet": works
dce rw    ping -c2 198.51.100.20           # road warrior through NAT: works
dce host-a ping -c2 -W1 10.2.0.10          # site A to site B: FAILS (no VPN yet)
dce nat-r iptables -t nat -L POSTROUTING -n -v   # MASQUERADE rule present
docker compose logs gw-a | tail -5         # charon started, no errors
```

The failing ping is the point: there is no route between the LANs except through a tunnel you will build.

If `--list-algs` shows no `mlkem` entries, the post-quantum parts of Example 8 and Drill 16 need a different build; everything else works.

---

## 2.6 Wireshark

1. Open **Wireshark.app** → **File → Open** → `~/ipsec-lab/captures/<name>.pcap`.
2. Useful display filters:

| Filter | Shows |
|---|---|
| `isakmp` | IKEv1 and IKEv2 messages (Wireshark names both "ISAKMP") |
| `esp` | ESP packets (including UDP-encapsulated ones) |
| `ah` | AH packets |
| `udp.port == 4500` | NAT-T traffic |
| `icmp` | Pings, including decrypted inner pings on the LAN side |

3. Recommended column: right-click the **ESP SPI** field → **Apply as Column**.

How-tos B7 and B8 show how to decrypt ESP and IKEv2 inside Wireshark.

---

## 2.7 Daily start, stop and reset

```bash
cd ~/ipsec-lab
docker compose up -d          # start
bin/use ex1                   # activate the example you are working on
docker compose stop           # stop (keeps everything)
docker compose down           # remove containers and networks (configs stay in the repo)
```

Reset a single gateway's SAs without changing configs: `docker compose restart gw-a`.

---

## 2.8 Troubleshooting the lab itself

| Symptom | Fix |
|---|---|
| `charon binary not found` in logs | Check `apk info -L strongswan | grep charon` inside the container and add the path to `entrypoint.sh` |
| `unable to create XFRM socket` or SAs fail to install | The runtime kernel lacks IPsec; see the preflight in 2.2 |
| `Pool overlaps with other one` on `docker compose up` | Another Docker network uses the same subnet; `docker network ls` and remove it |
| No `stdout` log output | Check that `strongswan-lab.conf` is mounted: `dce gw-a ls /etc/strongswan.d/` |
| `swanctl --load-all` reports a parse error | The error names the file and line; config files are under `nodes/<node>/conf.d/` |

---

## 2.9 Versions used in this course

| Component | Version | Checked |
|---|---|---|
| Alpine Linux (image base) | 3.24 | December 2026 |
| strongSwan (Alpine 3.24 package) | 6.0.7 | December 2026 |
| strongSwan upstream latest | 6.1.0 (September 2026) | December 2026 |
| Wireshark (Homebrew cask `wireshark-app`) | 4.6.x | December 2026 |

**Why Alpine 3.24 and not the newest release?** strongSwan 6.1 is **built without IKEv1 by default** (it must be enabled with `--enable-ikev1`) and warns that IKEv1 will be removed. Alpine 3.24's strongSwan 6.0.7 still includes IKEv1, which Example 4 needs. Everything else in the course also works on 6.1. In 6.1 the default for `auth` is `pubkey`; this course always sets `auth` explicitly, so configs work on both.
