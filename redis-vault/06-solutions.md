# Solutions

Model answers for `05-drills.md`. Other solutions can be just as good; check yours against the acceptance criteria, not against this text. Run from `redis-vault/lab`.

---

## Drill 1 — Session store

```text
HSET shop:session:s1 user 42 created 1767000000 cart_items 0 csrf 9f2c1e
EXPIRE shop:session:s1 1800
HEXPIRE shop:session:s1 600 FIELDS 1 csrf
HTTL shop:session:s1 FIELDS 1 csrf                 # ~600

# Every access: do the work and refresh the TTL in one round trip
MULTI
HINCRBY shop:session:s1 cart_items 1
EXPIRE shop:session:s1 1800
EXEC

MULTI
HGETALL shop:session:s1
EXPIRE shop:session:s1 1800
EXEC
TTL shop:session:s1                                # ~1800
```

After 600 s, `HGET shop:session:s1 csrf` returns nil while `user` remains. (Per-field expiry, `HEXPIRE`/`HTTL`, exists since Redis 7.4.)

**Why a hash.** One key per session means one TTL and one `DEL` at logout. Separate string keys need a TTL each and can expire at different times, leaving half a session. A JSON string must be read, parsed, changed and written back for every change, with a race between two requests; `HINCRBY` is atomic and touches one field.

## Drill 2 — Weekly leaderboard

```text
ZINCRBY shop:leaderboard:2026-w52 50 alice
ZINCRBY shop:leaderboard:2026-w52 20 bob
EXPIRE shop:leaderboard:2026-w52 1209600 NX       # NX: only if no TTL yet
ZRANGE shop:leaderboard:2026-w52 0 9 REV WITHSCORES
ZREVRANK shop:leaderboard:2026-w52 alice          # 0-based: add 1
ZSCORE shop:leaderboard:2026-w52 alice

# Top 3 over two weeks, without touching the week keys
ZUNIONSTORE shop:tmp:lb:2w 2 shop:leaderboard:2026-w51 shop:leaderboard:2026-w52
EXPIRE shop:tmp:lb:2w 60
ZRANGE shop:tmp:lb:2w 0 2 REV WITHSCORES
```

In the app, send `ZINCRBY` and `EXPIRE … NX` together in one pipeline. `ZUNION … WITHSCORES` (no store) also works, but returns every member in ascending order; for a large board the temporary key with a 60 s TTL is cheaper to page.

## Drill 3 — Rate limiter in the Shop API

`app/src/ratelimit.ts`:

```ts
import type { Redis } from './redis.ts';

// Fixed window: INCR the counter and set the expiry on the first hit, atomically in Lua.
const SCRIPT = `
local n = redis.call('INCR', KEYS[1])
if n == 1 then redis.call('EXPIRE', KEYS[1], ARGV[1]) end
return {n, redis.call('TTL', KEYS[1])}`;

export async function rateLimit(redis: Redis, client: string, limit = 10, windowSeconds = 10) {
  const key = `shop:ratelimit:${client}`;
  const [count, ttl] = (await redis.eval(SCRIPT, { keys: [key], arguments: [String(windowSeconds)] })) as number[];
  return { allowed: count <= limit, retryAfter: ttl };
}
```

In `server.ts`, at the start of the `/products/:id` branch:

```ts
const rl = await rateLimit(redis, req.socket.remoteAddress ?? 'unknown');
if (!rl.allowed) return send(res, 429, { error: 'too many requests' }, { 'Retry-After': String(rl.retryAfter) });
```

(and `import { rateLimit } from './ratelimit.ts';` at the top).

Two instances: `docker compose --profile app up -d --scale app=2` fails on the fixed host port; copy the `app` service as `app2` on port 3003 instead, and alternate requests between 3000 and 3003. The counter is in Redis, so the limit is shared.

Notes: `INCR` then `EXPIRE` as two separate commands is not safe: if the app dies in between, the key never expires. `MULTI` with `INCR` and `EXPIRE … NX` is an alternative to Lua. A fixed window allows up to 2× the limit around a window edge; a sliding window (sorted set of timestamps) or Redis 8.8's `INCREX` command (check its syntax in the command reference) smooths that.

## Drill 4 — A monitoring user for Redis

```bash
scripts/rcli acl setuser monitor on '>lab-only-monitor-pw' resetkeys resetchannels -@all \
  +ping +info +client\|list +slowlog\|get +latency\|latest +config\|get +cluster\|info
docker compose exec redis redis-cli --no-auth-warning --user monitor --pass lab-only-monitor-pw info memory | head -3
docker compose exec redis redis-cli --no-auth-warning --user monitor --pass lab-only-monitor-pw get shop:product:42   # NOPERM
```

Surviving a restart: `redis/start.sh` regenerates `users.acl` from `.env` each time, so add the user there, with a hashed password:

```sh
# .env:            REDIS_MONITOR_PASSWORD=…
# compose.yaml:    REDIS_MONITOR_PASSWORD: ${REDIS_MONITOR_PASSWORD:?set in .env}   (redis service)
# redis/start.sh, inside the ACL heredoc:
user monitor on #$(hash "$REDIS_MONITOR_PASSWORD") resetchannels -@all +ping +info +client|list +slowlog|get +latency|latest +config|get +cluster|info
```

`docker compose up -d redis` (the environment changed, so the container is recreated), then `docker compose exec redis cat /data/users.acl`: only `#<sha256>` hashes. `CONFIG GET` can reveal settings but not ACL passwords; if even that is too much, drop `+config|get` (most exporters work without it, with fewer metrics).

## Drill 5 — Redis backup script and restore test

`scripts/redis-backup.sh`:

```bash
#!/usr/bin/env bash
# Takes an RDB snapshot, copies it to .secrets/backups/ and keeps the newest 5.
set -euo pipefail
cd "$(dirname "$0")/.."
dest=.secrets/backups; keep=5
mkdir -p "$dest"
r() { scripts/rcli "$@" </dev/null | tr -d '\r'; }

before=$(r lastsave) || { echo "redis unreachable" >&2; exit 1; }
[[ "$before" =~ ^[0-9]+$ ]] || { echo "redis unreachable: $before" >&2; exit 1; }
sleep 1                                   # LASTSAVE has 1-second resolution
r bgsave schedule >/dev/null              # waits for a running AOF rewrite instead of failing
for _ in $(seq 1 120); do
  sleep 1
  [ "$(r lastsave)" != "$before" ] && break
done
[ "$(r lastsave)" != "$before" ] || { echo "BGSAVE did not finish in 120 s" >&2; exit 1; }
r info persistence | grep -q 'rdb_last_bgsave_status:ok' || { echo "BGSAVE failed" >&2; exit 1; }

file="$dest/dump-$(date +%Y%m%d-%H%M%S).rdb"
docker compose cp redis:/data/dump.rdb "$file"
ls -1t "$dest"/dump-*.rdb | tail -n +$((keep + 1)) | while read -r old; do rm -f -- "$old"; done
echo "backup: $file"
```

Test:

```bash
for i in $(seq 7); do scripts/redis-backup.sh; done; ls .secrets/backups | wc -l   # 5
docker compose stop redis; scripts/redis-backup.sh; echo "exit $?"; docker compose start redis   # non-zero
scripts/rcli set shop:before-backup 1; scripts/redis-backup.sh; scripts/rcli set shop:after-backup 1
# restore the newest file as in How-to B3, then:
scripts/rcli exists shop:before-backup shop:after-backup                              # 1
```

**RPO.**

| Event | Data loss with AOF everysec + hourly off-host backup |
|---|---|
| Process crash, host fine | About 1 second (AOF) |
| Disk or host lost | Up to 1 hour (last backup copied off the host) |
| Bad `FLUSHALL` | Up to 1 hour: the AOF faithfully records the `FLUSHALL`. If you notice before the next AOF rewrite, you can stop Redis, remove the `FLUSHALL` from the end of the incremental AOF file and restart, losing almost nothing |

Schedule with cron or a systemd timer on the host, and alert on a missing or failed run, not only on errors.

## Drill 6 — Vault policy for a new service

`policies/billing.hcl`:

```hcl
# billing: its own secrets (read only) and its own Transit key.
path "secret/data/billing/*" {
  capabilities = ["read"]
}
path "transit/encrypt/billing-pii" {
  capabilities = ["update"]
}
path "transit/decrypt/billing-pii" {
  capabilities = ["update"]
}
```

```bash
vault policy write billing policies/billing.hcl
vault write -f transit/keys/billing-pii
vault write auth/approle/role/billing token_policies=billing token_ttl=30m token_max_ttl=30m \
  secret_id_ttl=24h
vault kv put secret/billing/stripe api_key=lab-only-sk-test

RID=$(vault read -field=role_id auth/approle/role/billing/role-id)
SID=$(vault write -f -field=secret_id auth/approle/role/billing/secret-id)
BT=$(vault write -field=token auth/approle/login role_id="$RID" secret_id="$SID")

vault token capabilities "$BT" secret/data/billing/stripe     # read
vault token capabilities "$BT" secret/data/shop/redis         # deny
vault token capabilities "$BT" secret/metadata/billing/       # deny
VAULT_TOKEN=$BT vault write transit/encrypt/billing-pii plaintext=$(printf x | base64)   # works
VAULT_TOKEN=$BT vault write transit/encrypt/shop-pii plaintext=$(printf x | base64)      # permission denied
VAULT_TOKEN=$BT vault token lookup | grep -E '^ttl|policies'
```

Without `list` on `secret/metadata/billing/`, the service must know its secret names; that is usually what you want for a service.

## Drill 7 — Root token hygiene and rekey

```bash
OLD_ROOT=$(jq -r .root_token .secrets/init.json)
vault login -method=userpass username=ops
vault token revoke "$OLD_ROOT"
VAULT_TOKEN=$OLD_ROOT vault token lookup                  # permission denied / bad token

# New root token: needs 2 unseal shares
vault operator generate-root -init -format=json > .secrets/genroot.json
NONCE=$(jq -r .nonce .secrets/genroot.json); OTP=$(jq -r .otp .secrets/genroot.json)
vault operator generate-root -nonce="$NONCE" "$(jq -r '.unseal_keys_b64[0]' .secrets/init.json)"
ENC=$(vault operator generate-root -nonce="$NONCE" -format=json \
  "$(jq -r '.unseal_keys_b64[1]' .secrets/init.json)" | jq -r .encoded_token)
NEW_ROOT=$(vault operator generate-root -decode="$ENC" -otp="$OTP")
VAULT_TOKEN=$NEW_ROOT vault token lookup | grep policies   # [root]
# … the one emergency task …
VAULT_TOKEN=$NEW_ROOT vault token revoke -self
rm .secrets/genroot.json

# Rekey to 5 shares, threshold 3 (authorized by 2 old shares)
vault operator rekey -init -key-shares=5 -key-threshold=3 -format=json > .secrets/rekey.json
RNONCE=$(jq -r .nonce .secrets/rekey.json)
vault operator rekey -nonce="$RNONCE" "$(jq -r '.unseal_keys_b64[0]' .secrets/init.json)" >/dev/null
vault operator rekey -nonce="$RNONCE" -format=json \
  "$(jq -r '.unseal_keys_b64[1]' .secrets/init.json)" > .secrets/rekey-result.json
jq '.keys_base64 | length' .secrets/rekey-result.json       # 5

docker compose restart vault
for i in 0 1 2; do vault operator unseal "$(jq -r ".unseal_keys_b64[$i]" .secrets/init.json)"; done
# old shares: accepted one by one, then the combination fails at the threshold
vault operator unseal -reset
for i in 0 2 4; do vault operator unseal "$(jq -r ".keys_base64[$i]" .secrets/rekey-result.json)"; done
vault status | grep Sealed                                  # false

jq '{unseal_keys_b64: .keys_base64}' .secrets/rekey-result.json > .secrets/init.json   # lab only; no root token in it now
rm .secrets/rekey.json .secrets/rekey-result.json
docker compose exec vault grep -cE 'sys/(generate-root|rekey)' /vault/logs/audit.log   # > 0
```

`vault-init.sh` still works for unsealing (it uses the first two shares; with threshold 3, add a third share to its loop). The bootstrap script now needs `VAULT_TOKEN` set to an admin token, because there is no root token in the file.

## Drill 8 — Deliver a secret ID with response wrapping

```bash
# Admin side
WRAP=$(vault write -wrap-ttl=120s -field=wrapping_token -f auth/approle/role/shop-app/secret-id)
echo "$WRAP"                                          # hvs.… : the only value handed over

# Receiver side: check where it came from, then unwrap
vault write -format=json sys/wrapping/lookup token="$WRAP" | jq '.data | {creation_path, creation_ttl}'
SECRET_ID=$(VAULT_TOKEN=$WRAP vault unwrap -field=secret_id)
VAULT_TOKEN=$WRAP vault unwrap                       # fails: already used
printf %s "$SECRET_ID" > .secrets/approle/secret-id   # the app reads it on next start

# Expired wrap
WRAP2=$(vault write -wrap-ttl=5s -field=wrapping_token -f auth/approle/role/shop-app/secret-id)
sleep 6; VAULT_TOKEN=$WRAP2 vault unwrap             # fails: token expired
```

**Detecting interception.** The receiver checks `creation_path` (`auth/approle/role/shop-app/secret-id`) before unwrapping. If unwrapping fails although the token is fresh, someone else used it: treat the secret ID as compromised, alert, and destroy it via its accessor (`vault list auth/approle/role/shop-app/secret-id`, then `vault write auth/approle/role/shop-app/secret-id-accessor/destroy secret_id_accessor=<a>`). In CI, the pipeline hands over only the wrapping token, and the job unwraps at runtime; the secret ID is never in logs.

## Drill 9 — Rotate the Redis password without downtime

The idea: a Redis ACL user can have **several valid passwords**. Add the new one, move clients, remove the old one.

**Dev part.** `app/src/redis.ts`: keep the client in a holder and rebuild it with a fresh password from Vault on an authentication error.

```ts
import { readFile } from 'node:fs/promises';
import { createClient } from 'redis';
import { config } from './config.ts';
import { readKv } from './vault.ts';

export async function redisPassword(): Promise<string> { /* unchanged */ }

async function newClient() {
  const client = createClient({
    url: config.redisUrl,
    username: config.redisUsername,
    password: await redisPassword(),
    socket: { reconnectStrategy: (retries: number) => Math.min(retries * 200, 3000) },
  });
  client.on('error', (err: Error) => {
    console.error(`redis: ${err.message}`);
    if (/WRONGPASS|NOAUTH/.test(err.message)) void rebuild();
  });
  await client.connect();
  return client;
}

let current: Awaited<ReturnType<typeof newClient>>;
let rebuilding: Promise<void> | null = null;

function rebuild(): Promise<void> {
  // One rebuild at a time; re-read the password (Vault may hold a new one).
  rebuilding ??= (async () => {
    const old = current;
    try {
      current = await newClient();
      console.log('redis: reconnected with a fresh password');
      old.destroy();
    } catch (err) {
      console.error(`redis: rebuild failed: ${(err as Error).message}`);
    } finally {
      rebuilding = null;
    }
  })();
  return rebuilding;
}

export async function connectRedis() {
  current = await newClient();
  return () => current;          // callers ask for the current client each time
}

export type Redis = ReturnType<Awaited<ReturnType<typeof connectRedis>>>;
```

In `server.ts`: `const getRedis = await connectRedis();` and use `getRedis()` wherever `redis` was used. With `SECRET_SOURCE=vault`, `redisPassword()` reads Vault again on every rebuild.

**Ops part.** Make the ACL file durable, then rotate.

`redis/start.sh`: write the ACL file only when it does not exist yet (or when forced), so `ACL SAVE` survives restarts:

```sh
if [ ! -f /data/users.acl ] || [ "${REDIS_ACL_RESET:-0}" = "1" ]; then
cat > /data/users.acl <<ACL
…  (the same three user lines as before)
ACL
fi
```

`scripts/vault-bootstrap.sh`: do not overwrite a rotated password with the old `.env` value:

```bash
vault kv get secret/shop/redis >/dev/null 2>&1 || \
  vault kv put secret/shop/redis username=shop password="$REDIS_APP_PASSWORD" >/dev/null
```

`scripts/rotate-redis-password.sh`:

```bash
#!/usr/bin/env bash
# Rotates the "shop" Redis password with two valid passwords during the switch.
set -euo pipefail
cd "$(dirname "$0")/.."
r() { scripts/rcli "$@" </dev/null | tr -d '\r'; }
OLD=$(vault kv get -field=password secret/shop/redis)
NEW=$(openssl rand -base64 24 | tr -d '/+=')

r acl setuser shop ">$NEW"                    # 1. Redis accepts old and new
r acl save
vault kv put secret/shop/redis username=shop password="$NEW" >/dev/null   # 2. source of truth
docker compose up -d --no-deps --force-recreate app   # 3. move clients (or wait for them to reconnect)
sleep 5
r acl setuser shop "<$OLD"                    # 4. remove the old password
r acl save
docker compose exec redis redis-cli --no-auth-warning --user shop --pass "$OLD" ping || echo "old password rejected: OK"
echo "rotated"
```

Step 3 restarts the app container; with two or more instances behind a load balancer, restart them one at a time. Existing connections stay authenticated when a password is removed (Redis checks passwords only at `AUTH`), so even without step 3 nothing fails until a reconnect, and then the Dev part takes over.

Run the request loop from the drill during the script. Only `200` codes appear, because the app restarts with a password that Redis already accepts. Then check `docker compose restart redis`: the app reconnects, gets `WRONGPASS` only if it still had an old password, rebuilds, and continues.

## Drill 10 — Rolling Vault upgrade

`compose.upgrade.yaml` (an override file that pins the old version):

```yaml
services:
  vault-1: { image: hashicorp/vault:2.2.1 }
  vault-2: { image: hashicorp/vault:2.2.1 }
  vault-3: { image: hashicorp/vault:2.2.1 }
```

```bash
docker compose --profile vault-ha down -v
docker compose -f compose.yaml -f compose.upgrade.yaml --profile vault-ha up -d
export VAULT_ADDR=http://127.0.0.1:8210
vault operator init -recovery-shares=1 -recovery-threshold=1 -format=json > .secrets/ha-init.json
export VAULT_TOKEN=$(jq -r .root_token .secrets/ha-init.json)
vault secrets enable -path=secret kv-v2
vault operator members                                   # all 2.2.1

# Writer (second terminal; same exports). Uses vault-2 and vault-3 too, so it survives vault-1 restarts.
i=0; while true; do i=$((i+1)); for p in 8210 8220 8230; do
  VAULT_ADDR=http://127.0.0.1:$p vault kv put secret/counter n=$i >/dev/null 2>&1 && break; done \
  || echo "$(date +%T) write $i failed"; sleep 1; done

# 1. Snapshot
vault operator raft snapshot save .secrets/pre-upgrade.snap

# 2. Followers one at a time (find them with list-peers)
vault operator raft list-peers
docker compose -f compose.yaml --profile vault-ha up -d --no-deps vault-3      # without the override → 2.2.2
vault operator raft autopilot state | grep -E 'Healthy|vault-3' ; vault operator members
docker compose -f compose.yaml --profile vault-ha up -d --no-deps vault-2
vault operator raft autopilot state | grep -E 'Healthy|vault-2'

# 3. Leader last
vault operator step-down                                  # leadership moves to an upgraded node
docker compose -f compose.yaml --profile vault-ha up -d --no-deps vault-1
vault operator members                                    # all 2.2.2
```

If `vault-1` is not the leader in your run, upgrade the two followers first and the leader last, whatever their names. The writer shows a few failures at most, around the step-down. Upgrading the leader first forces a leader election onto an old node, and new-version nodes may write data an old leader cannot read; that is why the order matters.

**Note to write.** For 2.2.x the "important changes" page lists, among others: auth method tuning through `sys/mounts/auth/<path>/tune` requires `sudo` (check your admin policies and Terraform); the AWS KMS seal no longer reads default shared credentials files (matters for auto-unseal with AWS KMS); since 2.1.2, policy path names are lowercased; since 2.2.3, the sanitized config API no longer returns Raft `retry_join`.

## Drill 11 — Transit key rotation and rewrap

```bash
for i in $(seq 1 20); do curl -s -o /dev/null http://127.0.0.1:3000/customers/$i; done
scripts/rcli get shop:customer:1 </dev/null | jq -r .email          # vault:v1:…
OLD_CT=$(scripts/rcli get shop:customer:1 </dev/null | jq -r .email)
vault write -f transit/keys/shop-pii/rotate
```

`scripts/rewrap-customers.sh`:

```bash
#!/usr/bin/env bash
# Rewraps the encrypted e-mail of every cached customer to the newest key version.
set -euo pipefail
cd "$(dirname "$0")/.."
r() { scripts/rcli "$@" </dev/null | tr -d '\r'; }
n=0
r --scan --pattern 'shop:customer:*' | while read -r key; do
  [ -n "$key" ] || continue
  json=$(r get "$key"); [ -n "$json" ] || continue          # expired meanwhile
  ct=$(jq -r .email <<<"$json")
  new=$(vault write -field=ciphertext transit/rewrap/shop-pii ciphertext="$ct")
  r set "$key" "$(jq -c --arg e "$new" '.email = $e' <<<"$json")" KEEPTTL XX >/dev/null
  n=$((n + 1)); echo "$key → ${new:0:9}"
done
```

```bash
scripts/rewrap-customers.sh
scripts/rcli get shop:customer:1 </dev/null | jq -r .email          # vault:v2:…
vault write transit/keys/shop-pii/config min_decryption_version=2
vault write transit/decrypt/shop-pii ciphertext="$OLD_CT"           # fails: version too old
for i in $(seq 1 20); do curl -s http://127.0.0.1:3000/customers/$i | jq -r .email; done   # all fine
```

`KEEPTTL` keeps each key's remaining TTL; `XX` skips keys that expired during the run. Raising `min_decryption_version` first would make every `v1` value undecryptable: the app would return errors for cached customers until their TTL ran out. For a cache that is survivable (delete the keys and reload); for a **database**, it is data loss, so a database rewrap runs in batches, records progress, verifies that no `vault:v1:` value remains, and only then raises the minimum version.

## Capstone — The Shop API on Sentinel, with a failover runbook

**Ops: ACL users on the Sentinel nodes.** `sentinel/redis.conf`:

```text
bind 0.0.0.0
port 6379
appendonly yes
min-replicas-to-write 1
min-replicas-max-lag 10
# replication and Sentinel authenticate as "ops"
masteruser ops
masterauth lab-only-sentinel-ops-pw
user default off
user ops on >lab-only-sentinel-ops-pw ~* &* +@all
user shop on >lab-only-sentinel-shop-pw ~shop:* &shop:* +@all -@dangerous
```

`sentinel/sentinel.conf`: add `sentinel auth-user mymaster ops` and set `sentinel auth-pass mymaster lab-only-sentinel-ops-pw`. Store the `shop` password in Vault for this setup: `vault kv put secret/shop/redis-sentinel username=shop password=lab-only-sentinel-shop-pw` and add `secret/data/shop/redis-sentinel` to `policies/shop-app.hcl`. (Inline users in `redis.conf` keep the example short; production uses an ACL file, as in the core Redis.)

**Dev: Sentinel mode in the app.** In `config.ts` add `redisMode: env('REDIS_MODE', 'standalone')` and `sentinels: env('REDIS_SENTINELS', '')`. In `redis.ts`:

```ts
import { createClient, createSentinel } from 'redis';

export async function connectRedis() {
  const password = await redisPassword();
  if (config.redisMode === 'sentinel') {
    const sentinel = createSentinel({
      name: 'mymaster',
      sentinelRootNodes: config.sentinels.split(',').map((hp) => {
        const [host, port] = hp.split(':');
        return { host, port: Number(port) };
      }),
      nodeClientOptions: { username: config.redisUsername, password },
    });
    sentinel.on('error', (err: Error) => console.error(`redis-sentinel: ${err.message}`));
    await sentinel.connect();
    console.log('redis: connected through Sentinel to mymaster');
    return sentinel;
  }
  // … standalone client as before
}
```

`createSentinel` arrived with node-redis 5; check the option names against the node-redis documentation for the version you install. A service in an override file:

```yaml
services:
  app-sentinel:
    profiles: ["sentinel"]
    build: ./app
    environment:
      PORT: "3000"
      REDIS_MODE: sentinel
      REDIS_SENTINELS: sentinel-1:26379,sentinel-2:26379,sentinel-3:26379
      REDIS_USERNAME: shop
      SECRET_SOURCE: vault
      VAULT_ADDR: http://vault:8200
      VAULT_AUTH: approle
      VAULT_ROLE_ID_FILE: /secrets/role-id
      VAULT_SECRET_ID_FILE: /secrets/secret-id
      VAULT_KV_PATH: shop/redis-sentinel
      TRANSIT_KEY: shop-pii
    volumes: ["./.secrets/approle:/secrets:ro"]
    ports: ["127.0.0.1:3004:3000"]
```

Test with a request loop against port 3004 and `docker compose pause redis-s1`.

**Runbook outline** (`RUNBOOK-redis-failover.md`):

1. **Symptoms.** Alerts on Redis errors or latency; app logs with connection errors; Sentinel events `+sdown` / `+odown` / `+switch-master`.
2. **Check state.** `redis-cli -p 26379 sentinel get-master-addr-by-name mymaster` on two sentinels (they must agree); `sentinel replicas mymaster`; `info replication` on the new primary (`connected_slaves`).
3. **Decide.** Failover done and apps recovered → step 5. No failover after 30 s → check quorum (`sentinel ckquorum mymaster`), sentinel logs, network between sentinels. Split view between sentinels → stop and escalate; do not force a failover.
4. **Force a failover** (only with quorum and a healthy replica): `sentinel failover mymaster`.
5. **After.** Confirm writes (`INCR` a canary key); check `master_repl_offset` vs replicas; check app error rate is back to normal; note the time window of possibly lost writes.
6. **Return the old primary.** Fix the cause, start it; it joins as a replica. Check `master_link_status:up`. Fail back only if it matters (for example, instance size), with `sentinel failover` during a quiet period.
7. **Write up.** Timeline, data-loss window, cause, follow-ups.
