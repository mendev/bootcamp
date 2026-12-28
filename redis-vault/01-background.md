# Redis and HashiCorp Vault — Technical Background

This module is the theory of the course. It stands on its own so it can be uploaded to NotebookLM to produce a video, an audio overview, slides and a quiz.

**Audience.** Two groups: **developers** who use Redis and read secrets from Vault in their applications, and **operations engineers** who run both in production. Sections marked *(Dev)* or *(Ops)* lean towards one group; everything else is shared.

**Current as of:** December 2026 — Redis Open Source 8.10 and Vault 2.2.

---

# Part I — Redis

## 1. What Redis is

Redis is an **in-memory data structure server**. Clients send commands over TCP (port **6379** by default) to read and change values stored under keys. Because data lives in RAM, typical operations complete in well under a millisecond.

It is used as:

| Use | Why Redis fits |
|---|---|
| **Cache** in front of a database or API | Fast reads, per-key expiry, eviction when memory is full |
| **Session store** | Hashes with a TTL per session |
| **Rate limiter** | Atomic counters with expiry |
| **Leaderboards and rankings** | Sorted sets ordered by score |
| **Queues and event streams** | Lists and Streams with consumer groups |
| **Pub/Sub** messaging | Fire-and-forget fan-out to connected subscribers |
| **Search, JSON, vectors** | Redis Open Source 8 includes the query engine, JSON and vector types |

Redis Open Source 8 is available under the AGPLv3 open-source license as well as the dual RSALv2/SSPLv1 source-available licenses. Releases come roughly every three months (8.6 in February 2026, 8.8 in May, 8.10 in July 2026).

## 2. Data types *(Dev)*

| Type | Example commands | Typical use |
|---|---|---|
| **String** | `SET`, `GET`, `INCR`, `SET key val EX 60 NX` | Cached values, counters, locks |
| **Hash** | `HSET`, `HGET`, `HGETALL`, `HINCRBY`, `HEXPIRE` (per-field TTL) | Objects, sessions |
| **List** | `LPUSH`, `RPOP`, `BLPOP`, `LRANGE` | Simple queues, recent items |
| **Set** | `SADD`, `SISMEMBER`, `SINTER` | Tags, unique visitors |
| **Sorted set** | `ZADD`, `ZINCRBY`, `ZRANGE … REV WITHSCORES` | Leaderboards, time-ordered indexes |
| **Stream** | `XADD`, `XREADGROUP`, `XACK` | Durable event logs with consumer groups |
| **JSON**, **vector set**, **array** (8.8+) | `JSON.SET`, `VADD`, … | Documents, similarity search |

Key naming convention: `app:entity:id[:field]`, for example `shop:product:42`. Prefixes make ACL rules and monitoring easier.

## 3. How Redis executes commands

- Commands for one database execute **one at a time** on the main thread, so each command is **atomic**. I/O threads can parallelize network reads and writes, but command execution stays sequential.
- **Pipelining** sends many commands without waiting for each reply, cutting round trips.
- **Transactions** (`MULTI` … `EXEC`) run a batch atomically; `WATCH` adds optimistic locking.
- **Lua scripts** and **functions** run server-side and atomically.
- A slow command blocks everyone: `KEYS *`, `HGETALL` on a huge hash or `SMEMBERS` on a huge set. Use `SCAN`, `HSCAN`, `SSCAN` for iteration.

## 4. Expiry and eviction

- **Expiry:** `EXPIRE key seconds` or `SET … EX`. Expired keys are removed lazily on access and by a background sweep.
- **Eviction:** when memory reaches `maxmemory`, Redis applies `maxmemory-policy`:

| Policy | Evicts | Use for |
|---|---|---|
| `noeviction` | Nothing; writes fail with an error | Data that must not disappear (queues, primary data) |
| `allkeys-lru` / `allkeys-lfu` | Least recently / least frequently used of all keys | Pure caches |
| `volatile-lru` / `volatile-lfu` / `volatile-ttl` | Only keys that have a TTL | Mixed workloads |
| `allkeys-random` / `volatile-random` | Random | Rarely the right choice |

A cache without `maxmemory` grows until the operating system kills the process.

## 5. Caching patterns *(Dev)*

| Pattern | How it works | Watch out for |
|---|---|---|
| **Cache-aside** (lazy loading) | Read cache → on miss, read database and write the cache with a TTL | Stale data until TTL; the first request after expiry is slow |
| **Write-through** | Write the database and the cache together | Extra write latency |
| **Write-behind** | Write the cache; persist to the database asynchronously | Data loss if Redis fails before the write |
| **Invalidation on write** | Delete the cache key when the source changes | Races between a delete and a concurrent refill |

Common problems and fixes:

- **Cache stampede:** many requests miss the same key at once and all hit the database. Fixes: a short **lock** (`SET lock:key 1 NX EX 5`) so only one request refills; serving the stale value while one refreshes; **TTL jitter** (add a random 0–10 % to each TTL) so keys don't expire together.
- **Hot keys:** one key gets most traffic. Fixes: local in-process cache, key replication across shards, or splitting the value.
- **Big keys:** values of many megabytes or collections of millions of members slow everything and complicate replication. Keep values small; split collections.
- **Sensitive data in cache:** cached personal data is still personal data. Use TTLs, ACLs, TLS, and consider encrypting values before caching (Vault Transit, Part II).

## 6. Persistence *(Ops)*

| Mode | How | Data loss on crash | Cost |
|---|---|---|---|
| **None** | Pure in-memory | Everything | None |
| **RDB snapshots** | `save <seconds> <changes>` rules or `BGSAVE` fork a child that writes a compact file | Changes since the last snapshot | Fork needs memory (copy-on-write) |
| **AOF** (append-only file) | Every write is appended; `appendfsync everysec` (default), `always` or `no` | About 1 second with `everysec` | More disk I/O; periodic rewrite |
| **RDB + AOF** | AOF for durability, RDB-format base files for fast restarts | As AOF | Recommended when persistence matters |

Persistence is **not a backup**: copy RDB files off the host regularly and test restores.

Restore trap: a Redis started with `appendonly yes` and no AOF on disk creates a new, empty AOF and does **not** load `dump.rdb`. To restore from an RDB file, start with AOF off, then enable it at runtime (`CONFIG SET appendonly yes`) so Redis writes a new AOF from the loaded data.

## 7. Replication, Sentinel and Cluster *(Ops)*

### 7.1 Replication

A **replica** (`replicaof <primary> 6379`) receives a full copy, then a continuous stream of writes. Replication is **asynchronous**: a primary can acknowledge a write and fail before replicas receive it. `WAIT n timeout` and `min-replicas-to-write` reduce, but do not remove, this window.

### 7.2 Sentinel — high availability without sharding

**Sentinel** processes monitor a primary and its replicas. When a quorum agrees the primary is down (`down-after-milliseconds`), they elect a leader sentinel that **promotes a replica** and reconfigures the others. Clients ask Sentinel "where is the primary for `mymaster`?" and reconnect after a failover.

- Run at least **three** sentinels on independent hosts.
- Quorum = how many sentinels must agree the primary is down; a majority is still needed to authorize the failover.
- **Split brain:** a partitioned old primary may keep accepting writes that are later lost. `min-replicas-to-write 1` with `min-replicas-max-lag 10` makes a primary refuse writes when it cannot reach replicas.

### 7.3 Redis Cluster — sharding and HA

**Cluster** splits the keyspace into **16,384 hash slots**: `slot = CRC16(key) mod 16384`. Each primary owns a range of slots and has replicas.

- Clients are cluster-aware: a node answers `MOVED <slot> <node>` when a key lives elsewhere, and `ASK` during resharding.
- Multi-key commands (`MGET`, transactions, Lua) work only when all keys are in **one slot**. **Hash tags** force that: only the part inside `{…}` is hashed, so `{user:42}:profile` and `{user:42}:cart` share a slot.
- Failover is automatic: replicas of a failed primary take over when a majority of primaries agree.
- Typical minimum: **3 primaries + 3 replicas**.

| | Single + replicas | Sentinel | Cluster |
|---|---|---|---|
| Scales writes / memory | No | No | Yes (sharding) |
| Automatic failover | No | Yes | Yes |
| Client complexity | Lowest | Sentinel-aware client | Cluster-aware client |
| Multi-key operations | Any | Any | Same slot only |

## 8. Security *(Ops)*

- **Never expose Redis to the internet.** Bind to private interfaces; firewall port 6379.
- **ACLs:** named users with passwords, allowed **commands** (`+@read`, `-@dangerous`), **key patterns** (`~app:*`) and **channels** (`&app:*`). Disable the `default` user or give it a strong password. ACLs can live in an `aclfile`.
- **TLS** for client and replication traffic (`tls-port`, certificates — Part III issues them from Vault PKI).
- **Protected mode** refuses remote connections when no password is set.
- Rename or deny dangerous commands for application users: `FLUSHALL`, `CONFIG`, `DEBUG`, `KEYS`.
- Keep up with patch releases: several 2026 releases were security fixes.

## 9. Administration and maintenance *(Ops)*

| Task | Tools |
|---|---|
| Health and stats | `INFO` (sections: memory, persistence, replication, stats, clients), `PING` |
| Memory | `INFO memory` (`used_memory`, `mem_fragmentation_ratio`), `MEMORY USAGE key`, `MEMORY DOCTOR`, `redis-cli --bigkeys`, `--memkeys` |
| Slow commands | `SLOWLOG GET`, `slowlog-log-slower-than` |
| Latency | `LATENCY DOCTOR`, `redis-cli --latency` |
| Clients | `CLIENT LIST`, `CLIENT KILL`, `maxclients` |
| Persistence | `BGSAVE`, `LASTSAVE`, `BGREWRITEAOF`, `INFO persistence` |
| Config | `CONFIG GET/SET`, `CONFIG REWRITE`; prefer config files under version control |
| Upgrades | Upgrade replicas first, fail over, then upgrade the old primary (Sentinel/Cluster) |

Metrics to alert on: memory use vs `maxmemory`, `evicted_keys` rate, `connected_clients`, replication lag (`master_repl_offset` difference), `rdb_last_bgsave_status`, `aof_last_write_status`, hit ratio (`keyspace_hits` / (`keyspace_hits` + `keyspace_misses`)).

---

# Part II — HashiCorp Vault

## 10. Why a secrets manager

Secrets in code, config files, CI variables and wikis leak, never rotate, and cannot be audited. Vault centralizes them:

- **One place** with fine-grained access control.
- **Short-lived credentials** with leases instead of permanent passwords.
- **Encryption as a service** so applications don't manage keys.
- **Certificates on demand** from an internal PKI.
- **An audit log** of every request.

Vault Community Edition is free to use; Vault Enterprise adds features such as namespaces, replication and HSM support. Vault 2.0 was released in April 2026; 2.2 in October 2026.

## 11. Architecture

```text
 clients ──HTTPS API──▶ [ auth methods ] ─▶ token ─▶ [ policies ] ─▶ [ secrets engines ]
                                   │                                     │
                              [ audit devices ]                    [ barrier: AES-GCM ]
                                                                         │
                                                                  [ storage backend ]
```

- Everything Vault stores passes through the **barrier**, encrypted with an internal **encryption key**. The storage backend (integrated **Raft** storage in this course) never sees plaintext.
- The encryption key is protected by the **root key** (formerly "master key"). On start, Vault is **sealed**: it cannot decrypt anything until it is **unsealed**.
- **Shamir unseal:** at `vault operator init`, the root key is split into *N* **key shares** with a threshold *T* (for example 5 and 3). Any *T* holders together unseal Vault. No single person can.
- **Auto-unseal:** a cloud KMS, an HSM or another Vault's Transit engine protects the root key, so Vault unseals itself on restart. The shares become **recovery keys** for special operations.
- **Initial root token:** created at init with unlimited power. Use it to set up auth methods and an admin policy, then **revoke it**; generate a new one only for emergencies (`vault operator generate-root`).

## 12. Tokens, leases and TTLs

- Every authenticated request uses a **token**. Auth methods exchange an identity (a password, a Kubernetes service account, a JWT) for a token with attached **policies**.
- Tokens have a **TTL** and a **max TTL**; they can be **renewed** until the max TTL. Child tokens are revoked with their parent.
- **Leases** apply to dynamic secrets and some tokens: renew or let them expire; revoke early when needed.
- Each token has an **accessor** that can look up or revoke it without knowing the token itself — useful for administrators.
- **Response wrapping** returns a single-use **wrapping token** instead of the secret; the receiver unwraps it once. This delivers secrets (such as an AppRole secret ID) without exposing them in logs or transit.

## 13. Auth methods

| Method | Who uses it | How it proves identity |
|---|---|---|
| **Token** | Built in | An existing token |
| **Userpass / LDAP / OIDC** | Humans | Password, directory, single sign-on |
| **AppRole** | Applications, CI | A role ID (like a username) plus a secret ID (like a short-lived password) |
| **Kubernetes** | Pods | The pod's service account token, verified with the Kubernetes API |
| **JWT/OIDC** | CI (GitHub Actions, GitLab) and workloads | A signed JWT from a trusted issuer |
| Cloud (AWS, Azure, GCP) | Cloud workloads | Cloud identity documents |

Rule of thumb: humans use OIDC or LDAP; workloads use the platform identity they already have (Kubernetes, cloud, CI OIDC). AppRole is for everything else.

## 14. Policies

Policies are HCL documents granting **capabilities** on **paths**. Everything is denied unless granted.

```hcl
# app-read.hcl — read the app's Redis credentials, nothing else
path "secret/data/shop/redis" {
  capabilities = ["read"]
}
path "secret/metadata/shop/*" {
  capabilities = ["list"]
}
```

| Capability | Meaning |
|---|---|
| `create`, `read`, `update`, `delete`, `list` | CRUD on the path |
| `patch` | Partial update |
| `sudo` | Access to root-protected paths (some `sys/` endpoints) |
| `deny` | Overrides everything else |

Details that trip people up:

- **KV v2** paths include `data/` and `metadata/`: the secret `secret/shop/redis` is read at `secret/data/shop/redis`.
- `*` is a glob at the end; `+` matches one path segment.
- Since Vault 2.1.2, resource names in authorization paths (roles, users, policies…) are lowercased before policy checks, so mixed-case rules must be written in lowercase. Since 2.2.0, tuning auth methods through `sys/mounts/auth/<path>/tune` requires `sudo`.

## 15. Secrets engines

| Engine | Purpose | Key operations |
|---|---|---|
| **KV v2** | Versioned static secrets | `vault kv put/get/patch/delete/undelete/destroy/metadata`; version history; check-and-set |
| **PKI** | Internal certificate authority | Root and intermediate CAs, roles that constrain names and TTLs, issuing short-lived certificates, CRL/OCSP |
| **Transit** | Encryption as a service | `encrypt`, `decrypt`, `rewrap`, `rotate`, signing and HMAC; keys never leave Vault |
| Database, cloud, SSH… | Dynamic credentials | Short-lived users created on demand (not covered in depth here) |

### 15.1 PKI in practice

1. A **root CA** (kept offline or in a separate mount, long TTL).
2. An **intermediate CA** signed by the root, used for issuing.
3. **Roles** define what may be issued: allowed domains, IP SANs, key type, max TTL.
4. Services request certificates with short TTLs (hours or days) and renew them automatically — through Vault Agent, cert-manager or the Vault Secrets Operator.

Short-lived certificates make revocation lists less important: a compromised certificate simply expires.

### 15.2 Transit in practice *(Dev)*

The application sends plaintext (base64) to `transit/encrypt/<key>` and stores the returned ciphertext (`vault:v1:…`). To read, it calls `transit/decrypt/<key>`. Operators **rotate** the key; old ciphertext still decrypts, and `rewrap` upgrades it to the newest key version without exposing plaintext. Typical uses: encrypting personal data in a database, or sensitive values before caching them in Redis.

## 16. Audit devices *(Ops)*

An **audit device** (file, syslog or socket) logs every request and response. Sensitive values are **HMAC-hashed**, so the log can be searched (`vault write sys/audit-hash/<device> input=<value>`) without containing secrets. If no enabled audit device can record a request, Vault refuses the request — so audit storage must be reliable and monitored. Enable at least one audit device before production use; two on different targets is safer.

## 17. High availability with integrated storage (Raft) *(Ops)*

- Vault's **integrated storage** uses the **Raft** consensus protocol. A cluster of 3 or 5 nodes elects one **leader**; the others are **standbys** that forward requests to the leader. Writes need a majority (2 of 3, 3 of 5).
- Nodes join with `retry_join` blocks in configuration or `vault operator raft join`.
- `vault operator raft list-peers` shows members and roles; **Autopilot** monitors node health and cleans up dead servers.
- **Snapshots:** `vault operator raft snapshot save backup.snap` captures the full state; `snapshot restore` brings it back. This is the backup method — schedule it and test restores.
- Losing quorum (2 of 3 nodes down) stops writes. Recover by bringing nodes back or, in a disaster, rebuilding from a snapshot.

## 18. Getting secrets to applications

| Pattern | How | Best for |
|---|---|---|
| **Direct API / SDK** | The app authenticates and calls Vault | Apps that can handle tokens and renewal |
| **Vault Agent** | A sidecar or daemon authenticates, caches, renews and renders secrets into files with templates | Apps that read files or environment variables |
| **Vault Agent Injector** (Kubernetes) | A mutating webhook adds the Agent to pods based on annotations | Kubernetes apps, file-based secrets |
| **Vault Secrets Operator (VSO)** (Kubernetes) | Custom resources (`VaultConnection`, `VaultAuth`, `VaultStaticSecret`, `VaultPKISecret`, `VaultDynamicSecret`) sync Vault data into native Kubernetes Secrets and can restart workloads on change | Teams that want plain Kubernetes Secrets and GitOps-friendly manifests |
| **CSI provider** | Mounts secrets as a volume | Avoiding Kubernetes Secret objects |

VSO 2.0 (November 2026) removed the `kube-rbac-proxy` sidecar; metrics are now served by the operator itself.

## 19. Administration and maintenance *(Ops)*

| Task | How |
|---|---|
| Status | `vault status`, `vault operator raft list-peers`, `/v1/sys/health` (load-balancer health check) |
| Backups | Scheduled `raft snapshot save`, stored off-cluster and encrypted; restore tests |
| Upgrades | Read the "important changes" page first; upgrade standbys one at a time, then step down and upgrade the leader; take a snapshot before |
| Monitoring | Telemetry (`/v1/sys/metrics` in Prometheus format), audit-device health, seal status, leader changes, token and lease counts |
| Key management | `vault operator rotate` (new encryption key version), `vault operator rekey` (new unseal or recovery key shares) |
| Token hygiene | Short TTLs, no long-lived root tokens, revoke by accessor, `vault token lookup` |
| Policy reviews | Least privilege; review who can write `sys/` and `auth/` |
| Hardening | TLS everywhere, run as a non-root user, disable swap or set `disable_mlock` deliberately, restrict network access |

Container note: since Vault 2.0.2 the official images no longer require the `IPC_LOCK` capability; on hosts with swap, disable or encrypt swap and set `disable_mlock = true`.

---

# Part III — Using them together

## 20. Securing Redis with Vault

A realistic setup combines both halves:

1. **Credentials in Vault KV:** the Redis ACL password for the application lives at `secret/shop/redis`; only the app's policy can read it.
2. **TLS from Vault PKI:** Redis gets a server certificate from the intermediate CA; clients trust the CA certificate.
3. **Application identity:** outside Kubernetes the app logs in with **AppRole**; inside Kubernetes with **Kubernetes auth**, and VSO syncs the secret into a Kubernetes Secret.
4. **Encrypted cache values:** sensitive fields are encrypted with **Transit** before being written to Redis.
5. **Rotation:** change the password in Vault and in Redis (`ACL SETUSER`), and let VSO restart the workloads — or in a more advanced setup, let Vault's database secrets engine create short-lived Redis users.

## 21. Choosing between options

| Question | Simple answer | When to choose otherwise |
|---|---|---|
| Redis topology | Primary + replicas + Sentinel | Cluster when one node's memory or write throughput is not enough |
| Persistence | RDB + AOF `everysec` for data you need; none for a pure cache | `appendfsync always` only when the latency cost is acceptable |
| Vault storage | Integrated Raft, 3 or 5 nodes | 5 nodes when you need to survive two failures |
| Unseal | Auto-unseal with a cloud KMS | Shamir when no KMS is available or by policy |
| Secrets in Kubernetes | VSO | Agent injector when apps must not see Kubernetes Secrets |

---

## 22. Glossary

| Term | Definition |
|---|---|
| **ACL (Redis)** | Users with passwords and rules for commands, keys and channels |
| **AOF** | Append-only file; Redis persistence by logging every write |
| **AppRole** | Vault auth method for machines using a role ID and secret ID |
| **Audit device** | Vault component that logs every request and response, with secrets HMAC-hashed |
| **Auto-unseal** | Unsealing Vault with an external KMS or HSM instead of key shares |
| **Barrier** | Vault's encryption layer between its core and storage |
| **Cache-aside** | Read the cache; on a miss load from the source and fill the cache |
| **Cache stampede** | Many simultaneous misses for the same key overloading the source |
| **Eviction policy** | Rule Redis uses to free memory at `maxmemory` |
| **Hash slot** | One of 16,384 buckets that Redis Cluster distributes across primaries |
| **Hash tag** | The `{…}` part of a key that alone decides its hash slot |
| **KV v2** | Vault's versioned key-value secrets engine |
| **Lease** | Time-limited validity of a Vault secret or token |
| **PKI engine** | Vault's certificate authority |
| **Policy (Vault)** | HCL rules granting capabilities on paths |
| **Raft** | Consensus protocol behind Vault's integrated storage |
| **RDB** | Redis point-in-time snapshot file |
| **Replica** | A Redis node that copies a primary asynchronously |
| **Response wrapping** | Delivering a secret inside a single-use wrapping token |
| **Root token** | Unrestricted Vault token; revoke after setup |
| **Seal / unseal** | Vault's locked state, and the act of making its root key available |
| **Sentinel** | Redis processes that monitor primaries and perform failover |
| **Shamir key shares** | Pieces of the root key; a threshold of them unseals Vault |
| **Snapshot (Vault)** | Point-in-time backup of Raft storage |
| **Transit engine** | Vault encryption as a service |
| **TTL** | Time to live, for Redis keys and Vault tokens and leases |
| **Vault Agent** | Client daemon that authenticates, renews and renders secrets |
| **VSO** | Vault Secrets Operator: syncs Vault data into Kubernetes Secrets |

---

## 23. Key facts

1. Redis keeps data in memory and executes commands one at a time, so single commands are atomic.
2. Use `SCAN`, not `KEYS`, to iterate over keys in production.
3. Without `maxmemory`, a Redis cache grows until the host runs out of memory; with it, `maxmemory-policy` decides what to evict.
4. `allkeys-lru` or `allkeys-lfu` suits pure caches; `noeviction` suits data that must not disappear.
5. Cache-aside is the most common pattern; protect it against stampedes with locks and TTL jitter.
6. RDB snapshots can lose changes since the last snapshot; AOF with `everysec` loses about one second.
7. Redis replication is asynchronous, so a failover can lose recent writes.
8. Sentinel gives automatic failover without sharding; run at least three sentinels.
9. Redis Cluster shards keys over 16,384 hash slots; multi-key operations need all keys in one slot, which hash tags provide.
10. Secure Redis with ACL users, TLS, private networking, and a disabled or protected default user.
11. Vault encrypts everything behind the barrier; storage never sees plaintext.
12. A sealed Vault cannot read its data; Shamir key shares or auto-unseal make the root key available.
13. Revoke the initial root token after setting up auth methods and an admin policy.
14. Policies deny by default; KV v2 secrets are read at `<mount>/data/<path>`.
15. Tokens have TTLs and max TTLs; accessors let administrators manage tokens without knowing them.
16. Response wrapping delivers a secret through a single-use wrapping token.
17. The PKI engine issues short-lived certificates from an intermediate CA through roles.
18. Transit encrypts and decrypts without exposing keys; rotation plus `rewrap` upgrades old ciphertext.
19. If no audit device can log a request, Vault refuses it.
20. Vault integrated storage uses Raft with 3 or 5 nodes; `raft snapshot save` is the backup method.
