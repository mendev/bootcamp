# Module 5 — Learning Tasks (Drills)

Each drill has a goal, constraints and **acceptance criteria**. Try it yourself before opening Module 6. Difficulty: ★ basic, ★★ intermediate, ★★★ advanced.

Work in a new folder per drill (`examples/d1`, `examples/d2`, …) and activate it with `bin/use`. Everything runs in the local lab; no cloud account is needed.

| Block | Drills | Builds on |
|---|---|---|
| A — Fundamentals | 1–3 | Part A, Example 1 |
| B — Packet level | 4–6 | Examples 2, 5 |
| C — IKE | 7–9 | Examples 3, 4 |
| D — Designs | 10–12 | Examples 5, 6 |
| E — Remote access and operations | 13–16 | Examples 7, 8 |
| Capstone | — | Everything |

---

## Block A — Fundamentals

### Drill 1 ★ — Add a subnet to a policy-based tunnel

Site A gets a second network, 10.11.0.0/24 (create it with `ip addr add 10.11.0.1/24 dev lo` in a gw-a setup script). Host-b must reach 10.11.0.1 through the Example 1 tunnel.

Implement it **two ways**: (a) one CHILD SA with two local traffic selectors, (b) two separate CHILD SAs.

**Acceptance criteria**
- `dce host-b ping -c2 10.11.0.1` works in both variants.
- You can state how many CHILD SAs and how many kernel `dir out` policies each variant creates (from `swanctl --list-sas` and `ip xfrm policy`).
- You can explain in one sentence why both gateways had to change.

### Drill 2 ★ — An on-demand tunnel

Configure the A–B tunnel so that **neither** side starts it; the first packet from either LAN brings it up.

**Acceptance criteria**
- After `bin/use`, `swanctl --list-sas` is empty on both gateways and `swanctl --list-pols` shows trap policies.
- `dce host-a ping -c5 10.2.0.10` brings the tunnel up; you record how many of the five pings were lost and explain why.
- `ip xfrm monitor` on gw-a shows the `acquire` event.

### Drill 3 ★★ — Read the wire

Using a capture of the Example 1 tunnel with `ping -c5 -s 1000` from host-a to host-b:

**Acceptance criteria**
- A table with, for each direction: SPI, first and last sequence number, IP total length of the ESP packets.
- The SPIs match `swanctl --list-sas` (`in`/`out`) on gw-a — and you explain why gw-a's `out` SPI equals gw-b's `in` SPI.
- You calculate the expected ESP packet size for the 1028-byte inner packet (1000 bytes of data) by hand and it matches the capture.

---

## Block B — Packet level

### Drill 4 ★★ — Prove that AH cannot cross NAT

Change Example 5 (branch C behind NAT) to use **AH** in tunnel mode.

**Acceptance criteria**
- You record exactly what fails: does the IKE SA come up? The CHILD SA? Do packets arrive at gw-b, and what happens to them? (Logs, `ip -s xfrm state` error counters, capture on nat-r.)
- A short explanation referring to the fields AH authenticates.
- A working alternative that gives integrity without encryption through the same NAT (and a capture proving it).

### Drill 5 ★★ — Decrypt IKE_AUTH

Decrypt the IKE_AUTH exchange of the Example 1 tunnel in Wireshark (How-to B8).

**Acceptance criteria**
- A list of the payloads in the IKE_AUTH request and response, in order.
- The values of IDi, IDr, TSi and TSr, and the authentication method in the AUTH payload.
- Log level set back to 2 afterwards.

### Drill 6 ★★★ — GRE over IPsec transport mode

Build a GRE tunnel between gw-a and gw-b (172.16.0.1/30 ↔ 172.16.0.2/30), route the site networks over it, and protect **only GRE** with ESP in **transport mode**.

**Acceptance criteria**
- `dce host-a ping 10.2.0.10` works.
- A capture on gw-a's WAN side shows only ESP between 198.51.100.10 and .20 — no plain GRE.
- `swanctl --list-sas` shows `TRANSPORT` and selectors limited to protocol GRE (47).
- You explain why this design is common for SD-WAN and SSE site tunnels (one sentence).

---

## Block C — IKE

### Drill 7 ★★ — Fix three broken tunnels

Copy Example 1 into three folders and break one thing in each, **on gw-b only**:

| Folder | Change on gw-b |
|---|---|
| `d7-a` | `proposals = aes128gcm16-prfsha256-ecp256` |
| `d7-b` | `remote { id = gw-a.example.com }` (and the same in the secret) |
| `d7-c` | child `remote_ts = 10.111.0.0/24` |

For each, without looking at the diff:

**Acceptance criteria**
- The exact notify or log line that identifies the problem (for example `NO_PROPOSAL_CHOSEN`), and on which gateway you found it.
- Whether the IKE SA came up or not, and whether the CHILD SA did.
- The fix.

### Drill 8 ★★ — Prove perfect forward secrecy

Run the A–B tunnel twice with `rekey_time = 1m` on the child: once with `esp_proposals = aes256gcm16` and once with `aes256gcm16-ecp384`.

**Acceptance criteria**
- Log lines or decrypted captures showing the CREATE_CHILD_SA payloads in both runs; the difference is the `KE` payload.
- An explanation of what an attacker who later steals gw-a's PSK can decrypt from recorded traffic in each case.

### Drill 9 ★ — IKEv1 meets IKEv2

Set gw-a to `version = 2` and gw-b to `version = 1` (otherwise Example 4 Main Mode).

**Acceptance criteria**
- What happens, with the log lines from both sides.
- A configuration that lets gw-b accept **both** versions as responder, and proof that gw-a then connects with IKEv2.
- One sentence on when you would use that setting in real life.

---

## Block D — Designs

### Drill 10 ★★ — Hub and spoke

Site C (behind NAT) and site A both have tunnels to hub B only. Make host-c reach host-a **through gw-b**, with policy-based tunnels.

**Acceptance criteria**
- `dce host-c ping 10.1.0.10` and `dce host-a ping 10.3.0.10` work.
- No tunnel exists between gw-a and gw-c.
- You list the traffic selectors on every tunnel end and explain which ones had to grow.

### Drill 11 ★★★ — BGP over a route-based tunnel

Take Example 6 and replace the static routes with BGP (FRR is installed in the lab image). gw-a is AS 65001, gw-b AS 65002; peer over the tunnel addresses 169.254.10.1/2.

**Acceptance criteria**
- `vtysh -c 'show ip bgp summary'` shows the session Established on both sides.
- gw-a learns 10.2.0.0/24 **and** 10.22.0.0/24 from gw-b; no static routes for them exist.
- Adding a new network on gw-b (`ip addr add 10.33.0.1/24 dev lo` and a `network` statement) makes it reachable from host-a without touching gw-a.

### Drill 12 ★★ — Policy-based versus route-based, measured

Give each site three networks (site A: 10.1.0.0/24 plus 10.11.0.0/24 and 10.12.0.0/24 on `lo`; site B: 10.2.0.0/24 plus 10.21.0.0/24 and 10.22.0.0/24). Connect all of them with (a) a policy-based design and (b) the route-based design from Example 6.

**Acceptance criteria**
- A table comparing, for each design: number of CHILD SAs, number of kernel policies on gw-a, configuration lines changed to add a seventh network.
- A recommendation for a 50-branch network in two sentences.

---

## Block E — Remote access and operations

### Drill 13 ★★ — Full tunnel for the road warrior

Change Example 7 so that **all** of the client's traffic goes through gw-b, including traffic to other internet hosts (use gw-a's WAN address 198.51.100.10 as "the internet").

**Acceptance criteria**
- `dce rw ping -c3 198.51.100.10` works, and a capture on nat-r shows **no** ICMP between rw and 198.51.100.10 — only UDP 4500 to gw-b.
- You explain what gw-b needs so that the replies from 198.51.100.10 come back.
- The IKE connection itself keeps working (explain why the 0.0.0.0/0 selector does not swallow it).

### Drill 14 ★★ — Username and password with EAP

Replace the client certificate in Example 7 with **EAP-MSCHAPv2** (user `carol`, a password of your choice). The gateway still authenticates with its certificate.

**Acceptance criteria**
- The tunnel comes up; `swanctl --list-sas` on gw-b shows the EAP identity `carol`.
- A wrong password produces `AUTHENTICATION_FAILED`; you show the log line.
- You explain why the gateway cannot use EAP-MSCHAPv2 to authenticate itself.

### Drill 15 ★★ — Find and fix a PMTU black hole

On the Example 1 tunnel, block ICMP "fragmentation needed" on gw-a:

```bash
dce gw-a iptables -A OUTPUT -p icmp --icmp-type fragmentation-needed -j DROP
```

**Acceptance criteria**
- Evidence of the black hole: small pings work, `ping -M do -s 1472` to host-b gets **no** reply and no error, and a TCP transfer (`iperf3`) from host-a to host-b stalls.
- The largest DF ping that passes, found by trying sizes, and the overhead it implies.
- A fix on gw-a that makes the TCP transfer work **without** removing the ICMP block, and an explanation of why it does not fix the DF ping.

### Drill 16 ★★ — A crypto policy for your gateways

Write a short crypto policy (a table) for the lab gateways based on RFC 8221 and RFC 8247, then enforce it.

**Acceptance criteria**
- The policy lists allowed IKE and ESP algorithms, DH groups, PFS requirement, lifetimes and IKE version — and what is explicitly forbidden.
- gw-b's configuration enforces it: a peer offering `aes128-sha1-modp1024` is rejected with NO_PROPOSAL_CHOSEN; a compliant peer connects.
- If ML-KEM is available in your build, the policy prefers a hybrid post-quantum proposal while still accepting a classic one; you show which one a modern peer negotiates.

---

## Capstone ★★★ — A branch with two points of presence

Model an SSE-style site connection: **branch C** (behind NAT) connects to two "points of presence", **gw-a** (primary) and **gw-b** (secondary). The two PoPs are connected to each other (Example 6 tunnel).

Requirements:

1. Branch C builds **two route-based IKEv2 tunnels**, one to each PoP, through the NAT.
2. host-c reaches both 10.1.0.0/24 and 10.2.0.0/24. Normally **all** branch traffic goes through gw-a; gw-a forwards traffic for site B over the A–B tunnel.
3. If gw-a fails, traffic moves to gw-b within 30 seconds, and moves back when gw-a returns.
4. Failover uses strongSwan features (DPD and an updown script) — no manual commands.
5. Modern proposals with PFS; no AH; documented parameter sheet for both tunnels.

**Acceptance criteria**
- `dce host-c ping 10.2.0.10` runs continuously while you `docker compose pause gw-a`; replies stop for at most 30 seconds and then continue via gw-b. After `unpause`, traffic returns to gw-a.
- `ip route` on gw-c shows which tunnel is active at each stage.
- A one-page design note: topology, parameter sheets, failover sequence, and what you would change for production (for example BGP instead of updown scripts).
