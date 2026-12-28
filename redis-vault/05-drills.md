# Drills

Eleven drills and an optional capstone. Each has a goal, constraints and **acceptance criteria**: you are done when every criterion holds. Model answers are in `06-solutions.md`; try first.

> **AWS:** not used. Everything runs locally.

Difficulty: ★ short and guided · ★★ needs some design · ★★★ open-ended, several parts.

| # | Drill | Track | Difficulty |
|---|---|---|---|
| 1 | Session store | Both | ★ |
| 2 | Weekly leaderboard | Dev | ★ |
| 3 | Rate limiter in the Shop API | Dev | ★★ |
| 4 | A monitoring user for Redis | Ops | ★★ |
| 5 | Redis backup script and restore test | Ops | ★★ |
| 6 | Vault policy for a new service | Both | ★★ |
| 7 | Root token hygiene and rekey | Ops | ★★ |
| 8 | Deliver a secret ID with response wrapping | Both | ★★ |
| 9 | Rotate the Redis password without downtime | Both | ★★★ |
| 10 | Rolling Vault upgrade | Ops | ★★★ |
| 11 | Transit key rotation and rewrap | Dev | ★★ |
| C | Capstone: the Shop API on Sentinel, with a failover runbook | Both | ★★★ |

Suggested picks: **Dev track** 1, 2, 3, 6, 8, 9, 11. **Ops track** 1, 4, 5, 6, 7, 9, 10.

---

## Drill 1 — Session store ★ (Both)

**Goal.** Model web sessions in Redis.

**Constraints.** One hash per session, key `shop:session:<id>`. Fields `user`, `created`, `cart_items`. Sessions expire after 30 minutes without activity. A separate field `csrf` expires after 10 minutes on its own.

**Acceptance criteria.**
- [ ] A command sequence that creates a session, reads it, and increments `cart_items`.
- [ ] Every read or write refreshes the session TTL to 1,800 s (`TTL` shows ~1800 after each access).
- [ ] `csrf` disappears after its own TTL while the other fields remain (`HTTL` shows its TTL).
- [ ] You can explain why a hash is better here than one string key per field, and better than one JSON string.

## Drill 2 — Weekly leaderboard ★ (Dev)

**Goal.** A leaderboard of points per user that resets every week.

**Constraints.** Sorted set per ISO week: `shop:leaderboard:<yyyy>-w<ww>`. Keys expire 14 days after creation.

**Acceptance criteria.**
- [ ] Commands to add points, show the top 10 with scores (highest first), and show one user's rank (1-based) and score.
- [ ] The week key has a TTL set once, when created, not refreshed on every update.
- [ ] A query for "top 3 over the last two weeks" that combines two week keys without changing them.

## Drill 3 — Rate limiter in the Shop API ★★ (Dev)

**Goal.** Limit each client to 10 requests per 10 seconds on `/products/*`.

**Constraints.** State in Redis (so it works with several app instances). Key prefix `shop:ratelimit:`. The counter increment and the expiry must be atomic. Over the limit, answer `429` with a `Retry-After` header.

**Acceptance criteria.**
- [ ] `for i in $(seq 15); do curl -s -o /dev/null -w '%{http_code} ' http://127.0.0.1:3000/products/1; done` prints ten `200` and five `429`.
- [ ] After 10 s, requests succeed again.
- [ ] With two app containers behind the same Redis, the limit applies to the sum of requests.
- [ ] No key without a TTL is left behind (`scripts/rcli --scan --pattern 'shop:ratelimit:*'` then `TTL` on each is never `-1`).

## Drill 4 — A monitoring user for Redis ★★ (Ops)

**Goal.** A Redis user for a metrics exporter (for example `redis_exporter`) with the least privilege it needs.

**Constraints.** User `monitor`. It can run `PING`, `INFO`, `CLIENT LIST`, `SLOWLOG GET`, `LATENCY LATEST`, `CONFIG GET` and `CLUSTER INFO`. It reads no keys. The user survives a container restart.

**Acceptance criteria.**
- [ ] `INFO memory` and `SLOWLOG GET 1` work as `monitor`.
- [ ] `GET shop:product:42`, `CONFIG SET maxmemory 1mb`, `FLUSHALL` and `KEYS *` fail with `NOPERM`.
- [ ] After `docker compose restart redis`, the user still exists (think about `redis/start.sh`).
- [ ] The password is not stored in plain text anywhere in the container.

## Drill 5 — Redis backup script and restore test ★★ (Ops)

**Goal.** A backup script you could schedule, and a restore test that proves it works.

**Constraints.** `scripts/redis-backup.sh` triggers `BGSAVE`, waits until it has finished successfully, copies the RDB file to `.secrets/backups/` with a timestamp, and keeps the newest 5 files. It exits non-zero on failure.

**Acceptance criteria.**
- [ ] Running the script 7 times leaves exactly 5 files.
- [ ] The script fails (non-zero exit) when Redis is stopped.
- [ ] A restore from the newest backup, following B3, brings back a key written before the backup and not a key written after it.
- [ ] You can state the recovery point objective (RPO) of "AOF everysec + this backup every hour" for: a process crash, a lost disk, a bad `FLUSHALL`.

## Drill 6 — Vault policy for a new service ★★ (Both)

**Goal.** Onboard a `billing` service with least privilege.

**Constraints.** It reads secrets under `secret/billing/` (any depth) but cannot list or write them. It encrypts and decrypts with a new Transit key `billing-pii`. It logs in with AppRole; tokens live 30 minutes at most. It has no access to anything of `shop`.

**Acceptance criteria.**
- [ ] `policies/billing.hcl`, the Transit key and the AppRole role exist.
- [ ] `vault token capabilities <billing-token> secret/data/billing/stripe` → `read`; `… secret/data/shop/redis` → `deny`; `… secret/metadata/billing/` → `deny`.
- [ ] Encrypt and decrypt with `billing-pii` work with the billing token; `shop-pii` fails.
- [ ] `vault token lookup` on a billing token shows `ttl` ≤ 30 m.

## Drill 7 — Root token hygiene and rekey ★★ (Ops)

**Goal.** Run the single Vault without a standing root token, and change the unseal key shares.

**Constraints.** Use the single Vault (Shamir, 3 shares, threshold 2). Do not delete `.secrets/init.json` until the end; then replace it.

**Acceptance criteria.**
- [ ] The initial root token is revoked; `vault token lookup <old root>` fails.
- [ ] You generate a **new** root token with `vault operator generate-root` and two unseal shares, use it once, and revoke it.
- [ ] You rekey to 5 shares with threshold 3. The old shares no longer unseal; three new ones do (test with `docker compose restart vault`).
- [ ] The audit log shows the `generate-root` and `rekey` requests.

## Drill 8 — Deliver a secret ID with response wrapping ★★ (Both)

**Goal.** Get a fresh AppRole secret ID to the app without the value appearing in a shell history, log or CI output.

**Constraints.** The admin creates a wrapped secret ID with a 2-minute wrap TTL. Only the wrapping token is handed over. The app (or a startup script) unwraps it.

**Acceptance criteria.**
- [ ] `vault write -wrap-ttl=120s -f auth/approle/role/shop-app/secret-id` returns a wrapping token, not a secret ID.
- [ ] Unwrapping once returns a working secret ID; unwrapping a second time fails.
- [ ] A wrapping token older than 2 minutes cannot be unwrapped.
- [ ] You can explain how the receiver detects that someone else unwrapped the token first, and what it should do then.

## Drill 9 — Rotate the Redis password without downtime ★★★ (Both)

**Goal.** Change the `shop` user's password in Vault and Redis while the Shop API serves traffic, with no failed requests.

**Constraints.**
- Use the Compose lab (app with `SECRET_SOURCE=vault`).
- **Dev part:** when Redis answers `WRONGPASS` or a connection fails authentication, the app reads the password from Vault again and reconnects once.
- **Ops part:** a rotation script that uses Redis's support for several passwords per ACL user.
- Vault remains the source of truth; after the rotation, the Vault value and the only valid Redis password match.

**Acceptance criteria.**
- [ ] A request loop (`while true; do curl -s -o /dev/null -w '%{http_code}\n' …/products/$((RANDOM%50)); done | sort | uniq -c`) shows only `200` during the whole rotation.
- [ ] After the rotation, the old password fails (`AUTH shop <old>` → `WRONGPASS`) and the new one works.
- [ ] `docker compose restart app` after the rotation still works.
- [ ] `docker compose restart redis` after the rotation keeps the new password (the ACL file is no longer overwritten with the old `.env` value).

## Drill 10 — Rolling Vault upgrade ★★★ (Ops)

**Goal.** Upgrade the 3-node Raft cluster from 2.2.1 to 2.2.2 one node at a time, with a snapshot first.

**Constraints.** Start the `vault-ha` profile on 2.2.1 using a Compose override file (do not edit `compose.yaml`). Keep a client writing a counter secret every second during the upgrade.

**Acceptance criteria.**
- [ ] A snapshot taken before the first node is touched.
- [ ] Followers are upgraded first, one at a time; each is back as a healthy voter before the next (`vault operator raft autopilot state`).
- [ ] The leader is upgraded last, after `vault operator step-down`.
- [ ] `vault operator members` shows 2.2.2 on all three nodes; the writer saw at most a few seconds of errors, only around the step-down.
- [ ] A short written note: which items on the Vault "important changes" page you checked for 2.2.x.

## Drill 11 — Transit key rotation and rewrap ★★ (Dev)

**Goal.** Rotate `shop-pii`, rewrap every cached customer, then stop accepting version 1.

**Constraints.** Do not decrypt values to rewrap them. Iterate keys with `SCAN`, not `KEYS`. Customers in Redis are JSON with an `email` field holding the ciphertext.

**Acceptance criteria.**
- [ ] Before: at least 20 cached customers with `vault:v1:` e-mails (load `/customers/1` … `/customers/20`).
- [ ] After your script: all of them hold `vault:v2:` and keep their remaining TTL.
- [ ] `min_decryption_version` is 2; decrypting a saved `vault:v1:` ciphertext fails; `/customers/1` … `/customers/20` still work.
- [ ] You can explain what would break if you raised `min_decryption_version` before rewrapping, and how a database (not a cache) would change the plan.

## Capstone — The Shop API on Sentinel, with a failover runbook ★★★ (Both)

**Goal.** Run the Shop API against the Sentinel setup so a primary failure costs seconds, not an outage, and write the runbook an on-call engineer would use.

**Constraints.**
- **Dev:** `REDIS_MODE=sentinel` in the app uses the sentinels (`sentinel-1..3:26379`, master name `mymaster`) to find the primary and follows failovers.
- **Ops:** the Sentinel Redis nodes get ACL users (`ops`, `shop`) instead of `requirepass`; the Shop API's password still comes from Vault.
- A runbook (`RUNBOOK-redis-failover.md`): symptoms, checks, commands, decision points, what to do after the failover, and how to return the old primary.

**Acceptance criteria.**
- [ ] With a request loop running, `docker compose pause redis-s1` causes errors for at most about 15 s, after which requests succeed against the new primary without restarting the app.
- [ ] The app's logs show it noticed the new primary.
- [ ] The runbook was tested once by someone (or you, a day later) following it step by step.
