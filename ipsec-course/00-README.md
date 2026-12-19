# IPSec VPN — Bootcamp Course

A hands-on course that refreshes and deepens IPsec for an engineer moving into network security. It covers **IPsec, IKE (v1 and v2), VPNs, AH, ESP, security associations, tunnel mode and transport mode**, plus NAT traversal, PFS and modern crypto, policy-based versus route-based designs, remote access, and how IPsec site tunnels are used in SSE and SASE platforms.

Everything runs **locally on your Mac in containers**. No cloud account is needed and nothing costs money.

Content is current as of **December 2026**.

## Modules

| File | Module | Use it for |
|---|---|---|
| `01-background.md` | Technical background | Theory down to packet level; upload to NotebookLM for video, audio, slides and a quiz |
| `02-lab-setup.md` | Lab setup | Docker topology with three sites, a NAT router and a road warrior; strongSwan; Wireshark |
| `03-how-tos.md` | How-tos | Part A: your first tunnel and the four checks. Part B: 26 short recipes |
| `04-examples.md` | Worked examples | 8 complete scenarios (table below) |
| `05-drills.md` | Learning tasks | 16 drills with acceptance criteria, plus a capstone |
| `06-solutions.md` | Model solutions | Answers and configurations for every drill |
| `07-notebooklm-prompts.md` | NotebookLM prompts | Studio prompts per part and course-wide; do not upload |

### The examples

| # | Example | You will see |
|---|---|---|
| 1 | Production-style site-to-site | A parameter sheet, PFS, DPD and failure behaviour |
| 2 | Inside the packet | ESP vs AH × tunnel vs transport on the wire; overhead; decryption in Wireshark |
| 3 | IKEv2 message by message | IKE_SA_INIT, INVALID_KE_PAYLOAD, IKE_AUTH, rekey with PFS, delete |
| 4 | IKEv1 | Main Mode vs Aggressive Mode vs Quick Mode; why Aggressive + PSK is unsafe |
| 5 | NAT traversal | NAT detection, UDP 4500, keepalives |
| 6 | Route-based VPN | XFRM interfaces; adding a subnet with one route |
| 7 | Remote access | Certificates, virtual IPs, split tunnel |
| 8 | Crypto hardening and post-quantum | NO_PROPOSAL_CHOSEN; ML-KEM hybrid key exchange |

## Suggested path (about 3–4 days part-time)

| Day | Read | Do |
|---|---|---|
| 1 | Background §1–§8 | Lab setup and preflight; How-tos Part A; Examples 1–2; Drills 1–3 |
| 2 | Background §9–§11 | Examples 3–5; Drills 4–5, 7–9 |
| 3 | Background §12–§15 | Examples 6–7; Drills 6, 10–14 |
| 4 | Background §16–§20 | Example 8; Drills 15–16; capstone |

## Course decisions

| Topic | Decision |
|---|---|
| Course kind | Hands-on, local labs only |
| Depth | Refresher, then packet-level detail (header fields, IKE payloads, key derivation) |
| Topics beyond the core list | IKEv1 vs IKEv2 in depth; NAT traversal, PFS and crypto suites; policy-based vs route-based; remote access and SSE context |
| Lab platform | Docker containers on an Apple Silicon Mac (OrbStack or Docker Desktop); Alpine 3.24 with strongSwan 6.0.7 |
| Packet analysis | tcpdump in the containers, Wireshark on the Mac |
| Format | Same as the other courses, plus NotebookLM prompts and an HTML course guide |

## Conventions

- **Addresses:** "internet" 198.51.100.0/24; site LANs 10.1.0.0/24 (A), 10.2.0.0/24 (B), 10.3.0.0/24 (C, behind NAT); home network 192.168.50.0/24; remote-access pool 10.99.0.0/24.
- **Identities:** `gw-a.lab.test`, `gw-b.lab.test`, `gw-c.lab.test`, user `carol@lab.test`.
- **Workflow:** each example or drill has a folder under `examples/`; `bin/use <folder>` activates it; `bin/cap` captures packets into `captures/`.
- **`dce`** is an alias for `docker compose exec`.
- PSKs and keys in the course are lab values only.

## Cost and access

- Free. No AWS or other cloud account.
- Needs a Docker runtime whose kernel supports IPsec. Module 2 starts with a preflight check and lists what to skip if a feature (AH, XFRM interfaces, GRE) is missing.

## Where this course fits

| Order | Course |
|---|---|
| Alongside | SSE overview (concepts; this course's §15 links IPsec to SSE site tunnels) |
| Alongside | **IPSec VPN** (this course; no cloud needed, so it is not blocked by AWS account issues) |
| 1 | Terragrunt |
| 2 | GitHub Actions |
| 3 (planned) | Argo CD + Argo Workflows |

## Before you start — instructor note

- The configurations were written against strongSwan 6.0/6.1 documentation and Alpine 3.24 packages as of December 2026, but the course **has not been run end to end**. Expect small fixes; the troubleshooting method in Background §16 applies to the lab itself too.
- Things most likely to differ on your machine: whether the Docker runtime's kernel supports AH, XFRM interfaces and GRE (run the preflight); whether your strongSwan build includes ML-KEM (`swanctl --list-algs`) and EAP-MSCHAPv2; FRR daemon options in Drill 11; exact log wording.
- strongSwan 6.1 builds without IKEv1 by default. The lab pins Alpine 3.24 (strongSwan 6.0.7) so Example 4 works; everything else also runs on 6.1.

## Main sources

- RFC 4301 (architecture), RFC 4302 (AH), RFC 4303 (ESP), RFC 7296 (IKEv2), RFC 2409 (IKEv1), RFC 3947/3948 (NAT-T), RFC 4555 (MOBIKE), RFC 8221 and RFC 8247 (algorithms), RFC 9242 and RFC 9370 (intermediate exchange, multiple key exchanges), RFC 9329 (TCP encapsulation), RFC 9347 (IP-TFS).
- strongSwan documentation (docs.strongswan.org): swanctl.conf reference, route-based VPNs, kernel modules, release notes for 6.0.x and 6.1.0.
- Alpine Linux package index (strongSwan versions per release).
- The SSE course in this series, for SSE on-ramps and EdgeConnect site tunnels.
