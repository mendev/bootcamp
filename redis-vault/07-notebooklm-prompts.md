# NotebookLM Prompts

Upload **`01-background.md`** as the main source (add `00-README.md` if you want the course structure covered). Do **not** upload this file. Paste a prompt into the matching Studio option ("Customize" field). Section numbers (§N) refer to `01-background.md`.

The audience line is the same everywhere; change it if you share the notebook:

> Audience: experienced software engineers. Developers build services that use Redis and read secrets from Vault; operations engineers run both in production.

---

## Part I — Redis (§1–§9)

### Video overview

```text
Create a video overview of Part I (§1–§9): Redis. Audience: experienced software engineers — developers who use Redis in services and operations engineers who run it. Structure: (1) what Redis is and why it is fast (§1, §3); (2) the data types with one realistic use each (§2); (3) expiry, eviction and the caching patterns, with the cache stampede and its fixes (§4, §5); (4) persistence choices and the restore trap (§6); (5) replication, Sentinel and Cluster, using the comparison table (§7); (6) security and day-2 operations (§8, §9). Show commands on screen where the source has them. End with five things to check in a team's current Redis setup.
```

### Audio overview — Deep dive

```text
A deep-dive conversation about Redis for experienced engineers, from §1–§9. One host leans towards application development, the other towards operations. Cover: when Redis is the right tool and when it is not; cache-aside and the stampede problem (locks, TTL jitter); why replication is asynchronous and what that means in a Sentinel failover; how hash slots and hash tags shape key design in Redis Cluster; persistence versus backups. Include one disagreement worth having: a pure cache with no persistence versus AOF everysec. Avoid basic definitions; assume listeners know what a database and a cache are.
```

### Slides

```text
Create a 10-slide deck on Part I (§1–§9) for a mixed team of developers and operations engineers. One idea per slide: Redis in one picture; data types and uses; atomicity and slow commands; expiry and eviction policies (table); caching patterns and the stampede; persistence modes (table) and the restore trap; replication and Sentinel; Cluster and hash tags; ACLs and TLS; the metrics to alert on. Speaker notes with one example per slide.
```

---

## Part II — HashiCorp Vault (§10–§19)

### Video overview

```text
Create a video overview of Part II (§10–§19): HashiCorp Vault. Audience: experienced engineers, both developers and operations. Structure: (1) the problem with secrets in code and CI (§10); (2) the architecture: barrier, seal, unseal, Shamir and auto-unseal, root token (§11); (3) tokens, leases, accessors and response wrapping (§12); (4) auth methods for humans and workloads (§13); (5) policies, including the KV v2 data/ path (§14); (6) KV, PKI and Transit with one use each (§15); (7) audit devices (§16); (8) Raft HA and snapshots (§17); (9) getting secrets into applications, Agent and the Secrets Operator (§18); (10) day-2 operations (§19). Use the source's diagrams and tables.
```

### Audio overview — Deep dive

```text
A deep-dive conversation about running and using HashiCorp Vault, from §10–§19. One host is a developer who must integrate an application; the other is the operations engineer who runs Vault. Discuss: what "sealed" really means and why auto-unseal moves the risk to the KMS; why the root token should not exist day to day; how a workload proves its identity (AppRole versus Kubernetes auth); a policy mistake that is easy to make with KV v2; Transit versus encrypting in the application; why Vault refuses requests when audit logging fails; three-node versus five-node Raft clusters; VSO versus Vault Agent. Mention the recent 2.x changes from the source (lowercased policy paths, sudo for auth tuning, container mlock).
```

### Audio overview — Critique

```text
A critique-style conversation on §10–§19: two experienced engineers review a Vault setup in which every service uses one shared AppRole, the root token is kept in a password manager "for emergencies", there is one audit device writing to the local disk, and Vault runs as a single node with Shamir unseal. Find every weakness, explain the risk with the source's concepts, and agree on a prioritized fix list.
```

### Slides

```text
Create a 12-slide deck on Part II (§10–§19). Slides: why a secrets manager; architecture diagram; seal and unseal (Shamir vs auto-unseal); tokens, TTLs and wrapping; auth methods table; policies with one HCL example; KV v2, PKI, Transit; audit devices; Raft HA and snapshots; secrets into Kubernetes (VSO vs Agent Injector); administration checklist; five mistakes to avoid. Speaker notes for each.
```

---

## Part III — Together (§20–§21)

### Audio overview — Brief

```text
A short brief (about 5 minutes) on §20–§21: how Vault secures a Redis deployment end to end — credentials in KV, TLS certificates from PKI, application identity, Transit-encrypted cache values and password rotation — and the default choices in §21. Finish with the one-sentence recommendation for each row of the "Choosing between options" table.
```

---

## Course-wide

### Quiz

```text
Create a 20-question multiple-choice quiz from the whole source. Mix: 8 Redis questions (data types, eviction, persistence, Sentinel, Cluster, ACLs), 9 Vault questions (seal, tokens, policies and KV v2 paths, PKI, Transit, audit, Raft), 3 on using them together. Make wrong answers plausible. Explain each answer with the section number.
```

### Flashcards

```text
Create flashcards from the glossary (§22) and the key facts (§23). Front: a term or a short scenario ("A primary freezes; what decides when Sentinel acts?"). Back: a one- or two-sentence answer with the command or setting where relevant.
```

### Mind map

```text
Create a mind map with three branches: Redis (data types, execution model, expiry and eviction, caching patterns, persistence, HA: replication / Sentinel / Cluster, security, operations), Vault (architecture and seal, tokens and leases, auth methods, policies, secrets engines: KV / PKI / Transit, audit, Raft HA, delivery to apps, operations), and Together (credentials, TLS, identity, encryption, rotation). Use the source's section titles as nodes.
```

### Infographic

```text
Create an infographic "Redis + Vault in production" with four panels: (1) Redis HA choices — single, Sentinel, Cluster — with when to use each; (2) persistence modes and how much data each can lose; (3) the Vault request path: auth method → token → policy → secrets engine → barrier → storage, with audit on the side; (4) the five-step "Securing Redis with Vault" pattern from §20.
```

### Report — Study guide

```text
Write a study guide for the course: for each of §1–§21, three bullet points to remember and one question to test yourself. Then a one-page cheat sheet of the most important Redis and Vault commands that appear in the source, grouped by task.
```

### Report — Briefing for a team lead

```text
Write a two-page briefing for an engineering team lead who must decide how the team will run Redis and Vault. Cover: the recommended defaults from §21 and their trade-offs; the operational duties each choice brings (§9, §19); the risks of the common shortcuts (no maxmemory, no persistence plan, a standing root token, a single Vault node, secrets in Kubernetes Secrets without encryption at rest); and a 30-day adoption plan.
```
