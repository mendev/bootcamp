# Redis and HashiCorp Vault — Bootcamp Course

A short, hands-on course on Redis and HashiCorp Vault: how each works, how to use them from an application, how to run them highly available, and how Vault secures Redis. Two tracks share one core.

**Current as of December 2026** — Redis Open Source 8.10, Vault 2.2.2, Vault Secrets Operator 2.0.

## Who it is for

| Track | For | Focus |
|---|---|---|
| **Dev** | Developers and QA engineers | Data types, caching patterns, reading secrets, Transit encryption, password rotation in code |
| **Ops** | DevOps, platform and SRE engineers | ACLs, persistence and backups, Sentinel, Cluster, Vault Raft HA, unseal, upgrades, audit |
| **Both** | Everyone | The shared foundation, Cluster, PKI and TLS, Vault Agent, Kubernetes with VSO |

Prerequisites: comfortable with a shell, Docker Compose and HTTP APIs. Kubernetes basics for the k3d part.

## What you build

A small **Shop API** (TypeScript on Node 24) that caches products in Redis with stampede protection and encrypts customer e-mails with Vault Transit. Its Redis password lives in Vault. Around it: a Redis with ACL users and AOF, a single Vault with Raft storage and Shamir unseal, a Sentinel group, a 6-node Cluster, a 3-node Vault cluster with transit auto-unseal, Redis over TLS with certificates from Vault PKI, and finally the same app on k3d with the Vault Secrets Operator.

## Modules

| File | Content |
|---|---|
| `00-README.md` / `00-README.html` | This guide (the HTML file is a slide deck of it) |
| `01-background.md` | Theory for NotebookLM: Part I Redis (§1–§9), Part II Vault (§10–§19), Part III together (§20–§21), glossary, 20 key facts |
| `02-lab-setup.md` | Tools, versions, layout, smoke test, clean-up, troubleshooting |
| `03-how-tos.md` | Part A foundation (A1–A6), Part B recipes (B1–B12) marked Dev / Ops / Both |
| `04-examples.md` | Six complete scenarios |
| `05-drills.md` | Eleven drills with acceptance criteria, plus a capstone |
| `06-solutions.md` | Model answers |
| `07-notebooklm-prompts.md` | Studio prompts per part and course-wide |
| `lab/` | Compose file, configs, scripts, the Shop API and Kubernetes manifests |

### The examples

| # | Example | Track |
|---|---|---|
| 1 | Stop a cache stampede and measure the hit ratio | Dev |
| 2 | Sentinel failover under load | Ops |
| 3 | Cluster: hash tags, resharding and a failed primary | Both |
| 4 | Vault Raft: lose the leader, lose quorum, restore a snapshot | Ops |
| 5 | Redis over TLS with short-lived certificates from Vault PKI | Both |
| 6 | Kubernetes: rotate the Redis password with VSO, encrypt with Transit | Both |

## Suggested path (about 1.5 days part-time)

| Session | Shared | Dev track | Ops track |
|---|---|---|---|
| 1 (≈3 h) | Listen to the Part I and Part II overviews; lab setup; A1–A6 | — | — |
| 2 (≈3 h) | — | B1, B8, B9; Example 1; Drills 1–3 | B2–B4, B6; Examples 2 and 4; Drills 4, 5, 7 |
| 3 (≈3 h) | B5, B7, B11; Examples 3, 5, 6 | Drills 6, 8, 9, 11 | B10; Drills 6, 9, 10 |

The capstone is optional and needs both tracks; it works well as a pair exercise.

## Course decisions

| Decision | Choice | Why |
|---|---|---|
| Lab platform | Docker Compose, then k3d | Compose makes HA topologies cheap to start and break; k3d adds the Kubernetes integration |
| Redis edition | Redis Open Source 8 (official image) | Current major line; includes the query engine and JSON |
| Vault edition | Vault Community Edition 2.2 | Free; everything in the course works without Enterprise |
| Vault storage | Integrated Raft everywhere | The recommended storage; no external Consul |
| Unseal | Shamir on the single node, transit auto-unseal on the cluster | Learn both; the transit unsealer stands in for a cloud KMS |
| App language | TypeScript on Node 24, `redis` (node-redis 5), plain `fetch` for Vault | Matches the AI-Assisted Development course; the Vault HTTP API stays visible |
| Secrets in Kubernetes | VSO first, Agent Injector as a comparison | VSO is HashiCorp's recommended path for Kubernetes Secrets |
| Not covered in depth | Vault dynamic database secrets for Redis; Valkey and OpenBao forks | Out of scope for this short course |

## Cost and access

No cloud account and no cost. Everything runs on your laptop (Apple Silicon Mac assumed; Linux and Windows with WSL 2 work with the same Compose file).

> **AWS:** not used anywhere in this course.

## Time-sensitive items

- **Vault 2.x behaviour changes** that the course relies on or mentions: since 2.0.2 the official images no longer require `IPC_LOCK` (the lab sets `disable_mlock = true`); since 2.1.2 policy path names are lowercased; since 2.2.0 auth method tuning through `sys/mounts/auth/…/tune` needs `sudo`.
- **VSO 2.0 (November 2026)** removed the `kube-rbac-proxy` sidecar; metrics dashboards need the new `container="manager"` label.
- **Redis** ships a minor release about every three months, often with security fixes; 8.12 was in release candidate in October 2026. Update the image line in `lab/compose.yaml` when it is out.
- Check the image tags and chart versions in `02-lab-setup.md` §2 before you start.

## Conventions

- Run commands from `redis-vault/lab`. `VAULT_ADDR=http://127.0.0.1:8200` unless a step says otherwise.
- `scripts/rcli` is `redis-cli` as the `ops` user inside the core Redis container.
- Everything in `lab/.secrets/` and every password in config files is **lab only**. Plain HTTP for Vault is lab only.
- Keys used by the app start with `shop:`; the `shop` Redis user can only touch those.

## Before you start — instructor note

What was tested while writing this course, in a Linux workspace without Docker:

- The Redis configurations with Redis 7.0 binaries: the ACL start script and hashed passwords, the ACL rules (including the `report`, `monitor` and dual-password cases), RDB/AOF settings and the safe RDB restore procedure, Sentinel failover with the lab `sentinel.conf`, Cluster creation, hash tags, bulk loading and resharding, and TLS with `CONFIG SET tls-cert-file` reload.
- The Shop API with Node 22 type stripping against a real Redis and a stub Vault: cache-aside, stampede lock (100 → 1 database call), TTL jitter and the Transit flow.
- YAML parsing of `compose.yaml` and the Kubernetes files; shell syntax of all scripts.

**Not executed end to end:** anything with real Vault (the lab could not run Vault or Docker containers), so every `vault` command, the init/bootstrap/PKI scripts, Vault Agent, the HA cluster with transit auto-unseal, snapshots and upgrades are written from the documentation; Redis 8-specific commands (`HEXPIRE`, `HTTL`, `INCREX`); the real `redis` npm package (a stub was used, so check `set` options, `eval`, `destroy()` and `createSentinel` against the node-redis 5 documentation); the Docker Compose file as a whole; k3d, Helm, VSO and the Agent Injector. Expect a few small fixes on first run, and tell Claude what failed.

## Place in the series

Follows the AI-Assisted Development course for developers (same TypeScript style) and uses the k3d habits from the Terragrunt and GitHub Actions courses. It needs no AWS account, so it fits alongside the IPSec VPN course while an account is not ready.

## Main sources

- Redis documentation: data types, persistence, replication, Sentinel, Cluster specification, ACL, TLS — redis.io/docs
- Redis Open Source release notes 8.x — redis.io/docs/latest/operate/oss_and_stack/stack-with-enterprise/release-notes/redisce/
- HashiCorp Vault documentation: architecture, seal/unseal, Raft, auth methods, policies, KV, PKI, Transit, audit, Agent — developer.hashicorp.com/vault/docs
- Vault 2.x release notes and important changes — developer.hashicorp.com/vault/docs/updates
- Vault Helm chart and Vault Secrets Operator (installation, release notes) — developer.hashicorp.com/vault/docs/deploy/kubernetes
- node-redis — github.com/redis/node-redis
