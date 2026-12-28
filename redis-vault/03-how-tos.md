# How-tos

**Part A** builds the foundation in order; both tracks do all of it. **Part B** has recipes, one feature each; do the ones for your track (marked **Dev**, **Ops** or **Both**). Run all commands from `redis-vault/lab` with `VAULT_ADDR=http://127.0.0.1:8200` unless a step says otherwise.

> **AWS:** not used. Everything runs locally.

| Recipe | Track | Topic |
|---|---|---|
| B1 | Dev | Caching patterns in the Shop API |
| B2 | Ops | Redis ACL users |
| B3 | Ops | Persistence, backups and restore |
| B4 | Ops | Replication and Sentinel |
| B5 | Both | Redis Cluster |
| B6 | Ops | Vault HA with Raft and auto-unseal |
| B7 | Both | Vault PKI and Redis TLS |
| B8 | Dev | Vault Transit |
| B9 | Both | Vault Agent |
| B10 | Ops | Administration and maintenance |
| B11 | Both | Kubernetes: Vault, VSO and Redis on k3d |
| B12 | Both | Kubernetes: Vault Agent Injector |

---

# Part A — Foundation

## A1. Start Redis and talk to it

```bash
docker compose up -d redis
scripts/rcli ping                       # PONG, as user "ops"
scripts/rcli acl whoami                 # ops
scripts/rcli config get maxmemory-policy
```

`redis/start.sh` writes `users.acl` from `.env` with SHA-256 hashed passwords, then starts Redis with `redis/redis.conf` (ACL file, RDB + AOF, 256 MB, `allkeys-lru`). Look at it:

```bash
docker compose exec redis cat /data/users.acl
```

Note that `default` is `off`: an unauthenticated client can do nothing.

## A2. Tour of the data types

```bash
scripts/rcli                              # interactive prompt
```

```text
SET shop:greeting "hello" EX 60          # string with a 60 s TTL
TTL shop:greeting
INCR shop:counter:visits                 # atomic counter
HSET shop:session:abc user 42 cart 3     # hash
HINCRBY shop:session:abc cart 1
EXPIRE shop:session:abc 1800
LPUSH shop:queue:emails a b c            # list as a queue
RPOP shop:queue:emails
SADD shop:tags:42 red sale               # set
SISMEMBER shop:tags:42 sale
ZADD shop:leaderboard 120 alice 95 bob   # sorted set
ZINCRBY shop:leaderboard 30 bob
ZRANGE shop:leaderboard 0 -1 REV WITHSCORES
XADD shop:events * type order id 1001    # stream
XRANGE shop:events - +
TYPE shop:leaderboard
SCAN 0 MATCH shop:* COUNT 100            # never KEYS * in production
```

## A3. Start, initialize and unseal Vault

```bash
docker compose up -d vault
vault status                 # Initialized false, Sealed true (exit code 2)
scripts/vault-init.sh
```

The script runs `vault operator init -key-shares=3 -key-threshold=2`, stores the output in `.secrets/init.json`, unseals with two of the three shares, and enables a file audit device at `/vault/logs/audit.log`.

> **Lab only.** In production, each key share goes to a different person (often PGP-encrypted with `-pgp-keys`), and the root token is revoked after setup. Here all of it sits in one file so you can repeat the lab.

Try it by hand once:

```bash
docker compose restart vault
vault status                                          # Sealed true again
vault operator unseal "$(jq -r '.unseal_keys_b64[0]' .secrets/init.json)"   # Unseal Progress 1/2
vault operator unseal "$(jq -r '.unseal_keys_b64[2]' .secrets/init.json)"   # Sealed false
```

Any two shares work. A restart always seals Vault again; that is why production uses auto-unseal (B6).

## A4. Configure Vault: KV, policies, users, AppRole

```bash
scripts/vault-bootstrap.sh
vault login -method=userpass username=ops       # admin from now on
vault token lookup                              # policies: admin, default
```

What the bootstrap created:

| Item | Path | Purpose |
|---|---|---|
| KV v2 engine | `secret/` | Static secrets, versioned |
| Transit engine and key | `transit/keys/shop-pii` | Encrypting personal data (B8) |
| Policies | `admin`, `shop-app`, `dev` | See `policies/*.hcl` |
| Userpass users | `ops` (admin), `dev` (dev) | Humans |
| AppRole role | `auth/approle/role/shop-app` | The Shop API |
| Secret | `secret/shop/redis` | Redis user `shop` and its password |

Work with KV v2:

```bash
vault kv get secret/shop/redis
vault kv metadata get secret/shop/redis        # versions
vault kv patch secret/shop/redis note="rotated quarterly"
vault kv get -version=1 secret/shop/redis
vault kv put secret/shop/dev/feature-flags beta=true
```

Check a policy from the developer's side:

```bash
VAULT_TOKEN=$(vault login -method=userpass -token-only username=dev) \
  vault kv get secret/shop/redis           # permission denied: correct
VAULT_TOKEN=$(vault login -method=userpass -token-only username=dev) \
  vault kv get secret/shop/dev/feature-flags
```

## A5. Read a secret as an application (AppRole)

```bash
ROLE_ID=$(cat .secrets/approle/role-id)
SECRET_ID=$(cat .secrets/approle/secret-id)
APP_TOKEN=$(vault write -field=token auth/approle/login role_id="$ROLE_ID" secret_id="$SECRET_ID")
VAULT_TOKEN=$APP_TOKEN vault kv get -field=password secret/shop/redis
VAULT_TOKEN=$APP_TOKEN vault token lookup        # policies: default, shop-app; ttl 1h
VAULT_TOKEN=$APP_TOKEN vault kv put secret/shop/redis password=x    # permission denied
```

The same call over HTTP, as the app does it (`app/src/vault.ts`):

```bash
curl -s -H "X-Vault-Token: $APP_TOKEN" $VAULT_ADDR/v1/secret/data/shop/redis | jq .data.data
```

## A6. Run the Shop API

```bash
docker compose --profile app up -d --build
docker compose logs app          # "vault: logged in with approle", "redis: connected … as shop"
curl -i http://127.0.0.1:3000/products/42
curl -i http://127.0.0.1:3000/products/42
curl -s http://127.0.0.1:3000/stats
scripts/rcli get shop:product:42
scripts/rcli ttl shop:product:42             # 60–65 s (TTL + jitter)
```

| Endpoint | What it does |
|---|---|
| `GET /products/:id` | Cache-aside, TTL 60 s + jitter; `?lock=off` disables stampede protection |
| `POST /products/:id/invalidate` | Deletes the cache key |
| `GET /customers/:id` | Caches the customer with the e-mail encrypted by Transit |
| `GET /stats`, `POST /stats/reset` | Hits, misses, lock waits, database calls |
| `GET /healthz` | Redis `PING` |

The fake database answers after 200 ms (`DB_DELAY_MS`), so the response header `X-Time-Ms` shows hits and misses.

---

# Part B — Recipes

## B1. Caching patterns in the Shop API — Dev

Read `app/src/cache.ts`. The function `cacheAside()` does four things:

1. `GET` the key; on a hit, return it.
2. On a miss with locking on, `SET shop:lock:<key> 1 NX EX 5`. Only one caller gets the lock.
3. Callers without the lock poll the key every 25 ms for up to a second.
4. The lock holder loads from the database and writes the key with `EX = ttl + jitter`.

See the difference:

```bash
LOCK=off N=50 scripts/stampede.sh 42     # dbCalls ≈ 50
LOCK=on  N=50 scripts/stampede.sh 42     # dbCalls = 1, lockWaits ≈ 49
```

Invalidation on write: call `POST /products/42/invalidate` after the source changes. Deleting is safer than updating the cache in place, because two concurrent updates can write the cache in the wrong order.

| Choose | When |
|---|---|
| TTL only | Data can be stale for the TTL |
| TTL + invalidation on write | Writes go through code you control |
| Lock (as here) | Expensive loads, hot keys |
| Serve stale while one refreshes | Latency matters more than freshness (store a "soft expiry" inside the value) |

## B2. Redis ACL users — Ops

```bash
scripts/rcli acl list
scripts/rcli acl cat dangerous | head          # commands in the @dangerous category
```

Create a read-only reporting user limited to product keys:

```bash
scripts/rcli acl setuser report on '>lab-only-report-pw' '~shop:product:*' resetchannels -@all +@read +ping
scripts/rcli acl save                         # writes /data/users.acl
docker compose exec redis redis-cli --no-auth-warning --user report --pass lab-only-report-pw get shop:product:42
docker compose exec redis redis-cli --no-auth-warning --user report --pass lab-only-report-pw set shop:product:42 x   # NOPERM
scripts/rcli acl log 5                       # denied attempts
```

Rules of thumb: one user per application, keys limited by prefix, `-@dangerous` for applications, `default` off. Note that `redis/start.sh` rewrites the ACL file from `.env` on every container start; users added only with `ACL SETUSER` disappear then. Production keeps the ACL file (with hashed passwords) under configuration management.

## B3. Persistence, backups and restore — Ops

```bash
scripts/rcli info persistence | grep -E 'rdb_last_bgsave_status|aof_enabled|aof_last_write_status'
scripts/rcli config get save
scripts/rcli bgsave
scripts/rcli lastsave
docker compose exec redis ls -la /data /data/appendonlydir
```

`appendonlydir/` holds the AOF: a base file (RDB format) plus incremental files and a manifest.

Back up and restore:

```bash
# Back up: trigger a snapshot, copy it off the container
scripts/rcli bgsave && sleep 2
docker compose cp redis:/data/dump.rdb ./.secrets/dump-$(date +%Y%m%d%H%M).rdb

# Simulate loss
scripts/rcli flushall                           # works for "ops"; denied for "shop"
```

Restoring when AOF is enabled needs care. On start, Redis with `appendonly yes` and no AOF **creates an empty AOF and ignores `dump.rdb`**, so a naive restore loads nothing. The safe order: start with AOF off so Redis loads the RDB, switch AOF on at runtime so Redis writes a new AOF from memory, then restart normally.

```bash
BACKUP=.secrets/dump-<timestamp>.rdb            # the file you want to restore
docker compose stop redis
docker compose run --rm --no-deps -v "$PWD/$BACKUP:/backup.rdb:ro" --entrypoint sh redis -c \
  'rm -rf /data/appendonlydir && cp /backup.rdb /data/dump.rdb'
REDIS_EXTRA_ARGS="--appendonly no" docker compose up -d redis   # loads dump.rdb
scripts/rcli dbsize                                             # your keys are back
scripts/rcli config set appendonly yes                          # writes a new AOF from memory
scripts/rcli info persistence | grep aof_rewrite_in_progress     # wait for 0
docker compose up -d redis                                      # recreated with AOF on; loads the new AOF
scripts/rcli dbsize
```

Check the log lines `DB loaded from disk` and, after the last step, `DB loaded from append only file` (`docker compose logs redis`).

## B4. Replication and Sentinel — Ops

```bash
docker compose --profile sentinel up -d redis-s1 redis-s2 redis-s3 sentinel-1 sentinel-2 sentinel-3
S="docker compose exec redis-s1 redis-cli --no-auth-warning -a lab-only-sentinel-pw"
$S info replication                      # role:master, connected_slaves:2
docker compose exec sentinel-1 redis-cli -p 26379 sentinel get-master-addr-by-name mymaster
docker compose exec sentinel-1 redis-cli -p 26379 sentinel replicas mymaster | grep -A1 -E '^(ip|flags)$'
$S set shop:test 1                         # retry if NOREPLICAS right after start
docker compose exec redis-s2 redis-cli --no-auth-warning -a lab-only-sentinel-pw get shop:test   # 1
```

The primary refuses writes when no replica is in sync (`min-replicas-to-write 1`, `min-replicas-max-lag 10`). That limits how much a cut-off primary can accept and later lose.

Manual failover (planned maintenance):

```bash
docker compose exec sentinel-1 redis-cli -p 26379 sentinel failover mymaster
sleep 5
docker compose exec sentinel-1 redis-cli -p 26379 sentinel get-master-addr-by-name mymaster   # a replica's IP
```

Example 2 does an unplanned failover under load.

## B5. Redis Cluster — Both

```bash
docker compose --profile cluster up -d
docker compose logs cluster-create          # "[OK] All 16384 slots covered."
C="docker compose exec redis-c1 redis-cli --no-auth-warning -a lab-only-cluster-pw"
$C cluster info | head -3                   # cluster_state:ok
$C cluster shards | grep -E 'hostname|role|slots' | head -20
$C cluster keyslot shop:product:42
$C set shop:product:42 x                    # MOVED <slot> redis-cN:6379 (unless c1 owns it)
$C -c set shop:product:42 x                 # -c follows redirects
$C -c mset shop:a 1 shop:b 2                # CROSSSLOT
$C -c mset '{shop:cart:7}:items' 3 '{shop:cart:7}:total' 4200   # OK: same hash tag, same slot
```

Developers: the client must be cluster-aware (node-redis `createCluster`), and every multi-key operation, transaction or Lua script must touch one slot. Design keys with hash tags from the start; changing key names later means migrating data.

Ops: check and rebalance:

```bash
docker compose exec redis-c1 redis-cli --no-auth-warning -a lab-only-cluster-pw --cluster check 10.250.1.11:6379
```

Example 3 adds a node and reshards.

## B6. Vault HA with Raft and auto-unseal — Ops

```bash
docker compose --profile vault-ha up -d
docker compose logs unsealer-setup            # "transit key ready"
export VAULT_ADDR=http://127.0.0.1:8210        # vault-1
vault operator init -recovery-shares=3 -recovery-threshold=2 -format=json > .secrets/ha-init.json
vault status                                   # Sealed false right away: auto-unseal
export VAULT_TOKEN=$(jq -r .root_token .secrets/ha-init.json)
sleep 10
vault operator raft list-peers                 # vault-1 leader, vault-2 and vault-3 followers
VAULT_ADDR=http://127.0.0.1:8220 vault status | grep -E 'HA Mode|Active Node'
```

vault-2 and vault-3 found the leader through `retry_join` and unsealed themselves with the same transit key. With auto-unseal, `init` returns **recovery keys** instead of unseal keys; they authorize `generate-root` and similar operations but cannot unseal.

```bash
vault operator raft autopilot state | head -20     # health of each server
vault operator members                              # all nodes and their versions
```

> The unsealer is a dev-mode Vault that keeps its key only in memory. **If it restarts, the cluster can never unseal again.** That is the real lesson of auto-unseal: the KMS key is now the most important thing you own. Production uses a cloud KMS or HSM with backups and access control.

Set the variables back for the rest of the course: `export VAULT_ADDR=http://127.0.0.1:8200; unset VAULT_TOKEN`.

## B7. Vault PKI and Redis TLS — Both

```bash
scripts/pki-setup.sh        # root CA (pki/), intermediate (pki_int/), role "redis"
vault list pki_int/roles
vault read pki_int/roles/redis | grep -E 'allowed_domains|max_ttl|key_type'
scripts/pki-issue.sh 72h    # writes .secrets/tls/redis.crt, redis.key, ca-chain.crt
docker compose --profile tls up -d redis-tls
```

Connect with and without TLS (`T` runs redis-cli as `ops` inside the container):

```bash
T() { docker compose exec redis-tls sh -c 'exec redis-cli -h redis-tls -p 6380 --no-auth-warning --user ops --pass "$REDIS_OPS_PASSWORD" "$@"' sh "$@"; }
T --tls --cacert /tls/ca-chain.crt ping                         # PONG
T ping                                                           # fails: the server speaks only TLS
openssl s_client -connect 127.0.0.1:6380 -CAfile .secrets/tls/ca-chain.crt </dev/null 2>/dev/null \
  | grep -E 'subject=|issuer=|Verify return code'
```

The app over TLS (`rediss://`, trusting the lab root CA):

```bash
docker compose --profile tls up -d --build app-tls
curl -i http://127.0.0.1:3002/products/42
```

Renew without a restart: issue a new certificate and tell Redis to reload it.

```bash
scripts/pki-issue.sh 72h
T --tls --cacert /tls/ca-chain.crt config set tls-cert-file /tls/redis.crt
```

Setting `tls-cert-file` again makes Redis reload the certificate and key files. Revoke a certificate by serial number when a key leaks:

```bash
vault list pki_int/certs
vault write pki_int/revoke serial_number=<serial>
```

## B8. Vault Transit — Dev

```bash
vault write transit/encrypt/shop-pii plaintext=$(printf 'dana@example.test' | base64)
# ciphertext: vault:v1:...
vault write -field=plaintext transit/decrypt/shop-pii ciphertext='vault:v1:...' | base64 -d
```

In the app:

```bash
curl -s http://127.0.0.1:3000/customers/7 | jq      # plain e-mail in the response
scripts/rcli get shop:customer:7                      # e-mail as vault:v1:... in Redis
```

Rotate and rewrap:

```bash
vault write -f transit/keys/shop-pii/rotate
vault read transit/keys/shop-pii | grep -E 'latest_version|min_decryption_version'
vault write transit/encrypt/shop-pii plaintext=$(printf x | base64)   # now vault:v2:...
vault write transit/rewrap/shop-pii ciphertext='vault:v1:...'          # → vault:v2:..., no plaintext exposed
```

Old ciphertext still decrypts until you raise `min_decryption_version`. Rewrap stored values first. The `dev` policy can encrypt but not decrypt: a developer can write test data but cannot read production personal data.

## B9. Vault Agent — Both

Vault Agent logs in, renders secrets into files, renews or re-authenticates, and proxies API calls with its own token.

```bash
docker compose --profile agent up -d --build
docker compose logs vault-agent | grep -iE 'authentication successful|rendered'
docker compose exec vault-agent cat /rendered/redis-password; echo
curl -i http://127.0.0.1:3001/products/42          # app-agent: password from the file
curl -s http://127.0.0.1:3001/customers/7           # Transit calls go through the Agent proxy
```

`app-agent` has no Vault credentials at all: `SECRET_SOURCE=file` reads `/rendered/redis-password`, and Transit calls go to `http://vault-agent:8100`, where the Agent adds its token (`api_proxy { use_auto_auth_token = true }`).

Change the secret and watch the file follow (the Agent re-renders static secrets every 30 s, `template_config`):

```bash
vault kv patch secret/shop/redis note="agent test"
vault kv get -field=password secret/shop/redis
sleep 35; docker compose logs --since 1m vault-agent | grep -i render
```

The file changes only when the password changes. The app still holds the old connection; Drill 9 handles rotation.

## B10. Administration and maintenance — Ops

### Redis

```bash
scripts/rcli info server | grep -E 'redis_version|uptime_in_days'
scripts/rcli info memory | grep -E 'used_memory_human|maxmemory_human|mem_fragmentation_ratio'
scripts/rcli info stats | grep -E 'keyspace_hits|keyspace_misses|evicted_keys|expired_keys'
scripts/rcli info clients | grep connected_clients
scripts/rcli memory usage shop:product:42
scripts/rcli memory doctor
docker compose exec redis sh -c 'redis-cli --no-auth-warning --user ops --pass "$REDIS_OPS_PASSWORD" --bigkeys'
scripts/rcli slowlog get 5
scripts/rcli latency doctor
scripts/rcli client list
```

Fill memory and watch eviction:

```bash
scripts/rcli config set maxmemory 5mb
docker compose exec redis sh -c 'redis-benchmark --user ops -a "$REDIS_OPS_PASSWORD" -t set -n 200000 -d 512 -r 1000000 -q'
scripts/rcli info stats | grep evicted_keys          # > 0
scripts/rcli config set maxmemory 256mb
```

Upgrade with Sentinel: upgrade one replica, wait for `master_link_status:up`, upgrade the next replica, `SENTINEL FAILOVER`, then upgrade the old primary. Read the release notes' "upgrade urgency" first.

### Vault

```bash
vault status
curl -s $VAULT_ADDR/v1/sys/health | jq '{initialized, sealed, standby, version}'
vault audit list -detailed
docker compose exec vault tail -n 2 /vault/logs/audit.log | jq '{time, type, path: .request.path, user: .auth.display_name}'
```

Audit entries hash secrets with HMAC. To find requests that carried a given value, hash it with the same device:

```bash
vault write -field=hash sys/audit-hash/file input="$(vault kv get -field=password secret/shop/redis)"
docker compose exec vault grep -c "<hash>" /vault/logs/audit.log
```

Tokens and leases:

```bash
vault list auth/token/accessors | head          # requires sudo on auth/token/accessors (admin has it)
vault token lookup -accessor <accessor>
vault token revoke -accessor <accessor>
vault read sys/key-status                         # encryption key term
vault operator rotate                             # new encryption key version; old data stays readable
```

Metrics in Prometheus format:

```bash
curl -s -H "X-Vault-Token: $(vault print token)" "$VAULT_ADDR/v1/sys/metrics?format=prometheus" | grep -E '^vault_core_unsealed|^vault_runtime_alloc_bytes'
```

Raft snapshots (single node uses Raft too):

```bash
vault operator raft snapshot save .secrets/vault-$(date +%Y%m%d).snap
ls -la .secrets/*.snap
```

Upgrade checklist: read the "important changes" page for every version you cross; take a snapshot; upgrade standbys one at a time; `vault operator step-down` on the leader; upgrade the old leader; check `vault operator members`. Drill 10 rehearses it.

## B11. Kubernetes: Vault, VSO and Redis on k3d — Both

```bash
k3d cluster create rv-lab --agents 1
helm repo add hashicorp https://helm.releases.hashicorp.com && helm repo update
helm install vault hashicorp/vault -n vault --create-namespace -f k8s/vault-values.yaml
kubectl -n vault rollout status statefulset/vault
kubectl -n vault port-forward svc/vault 18200:8200 >/dev/null 2>&1 &
VAULT_ADDR=http://127.0.0.1:18200 VAULT_TOKEN=lab-only-root scripts/k8s-vault-setup.sh
```

The script enables Kubernetes auth with two roles bound to service accounts in namespace `shop`, both with `audience=vault`, and stores the Redis passwords.

```bash
helm install vault-secrets-operator hashicorp/vault-secrets-operator \
  -n vault-secrets-operator --create-namespace --version 2.0.0 -f k8s/vso-values.yaml
kubectl -n vault-secrets-operator rollout status deployment
kubectl apply -f k8s/shop-base.yaml
kubectl apply -f k8s/vso-secrets.yaml
kubectl -n shop get vaultstaticsecrets
kubectl -n shop get secret shop-redis -o jsonpath='{.data.password}' | base64 -d; echo
```

Deploy Redis and the app (the app image is built locally and imported into k3d):

```bash
kubectl apply -f k8s/redis.yaml
docker build -t shop-app:lab app && k3d image import shop-app:lab -c rv-lab
kubectl apply -f k8s/app.yaml
kubectl -n shop rollout status deployment/shop-app
kubectl -n shop port-forward svc/shop-app 3080:80 >/dev/null 2>&1 &
curl -i http://127.0.0.1:3080/products/42
curl -s http://127.0.0.1:3080/customers/7
```

Two identities are at work: VSO logs in as `shop` to sync the password into a Secret, and the app logs in itself as `shop` (projected token with audience `vault`) for Transit. Example 6 rotates the password end to end.

## B12. Kubernetes: Vault Agent Injector — Both

The injector (enabled in `k8s/vault-values.yaml`) adds a Vault Agent to pods with annotations. The pod sees files, never a Kubernetes Secret.

The injector's agent logs in with the pod's normal service account token, whose audience is the API server. Create a role without an audience requirement for it:

```bash
VAULT_ADDR=http://127.0.0.1:18200 VAULT_TOKEN=lab-only-root vault write auth/kubernetes/role/shop-injector \
  bound_service_account_names=shop bound_service_account_namespaces=shop \
  token_policies=shop-app token_ttl=1h
```

```yaml
apiVersion: v1
kind: Pod
metadata:
  name: injector-demo
  namespace: shop
  annotations:
    vault.hashicorp.com/agent-inject: "true"
    vault.hashicorp.com/role: "shop-injector"
    vault.hashicorp.com/agent-inject-secret-redis-password: "secret/data/shop/redis"
    vault.hashicorp.com/agent-inject-template-redis-password: |
      {{- with secret "secret/data/shop/redis" -}}{{ .Data.data.password }}{{- end -}}
spec:
  serviceAccountName: shop
  containers:
    - name: demo
      image: busybox:1.37
      command: ["sh", "-c", "cat /vault/secrets/redis-password; echo; sleep 3600"]
```

```bash
kubectl apply -f injector-demo.yaml      # save the YAML above first
kubectl -n shop get pod injector-demo    # 2/2: demo + vault-agent sidecar
kubectl -n shop logs injector-demo -c demo
kubectl -n shop delete pod injector-demo
```

| | VSO | Agent Injector |
|---|---|---|
| Result | Kubernetes Secret | Files in a shared volume |
| Extra containers | One operator per cluster | One sidecar per pod |
| Secret visible to `kubectl get secret` | Yes (protect with RBAC, encryption at rest) | No |
| Change handling | Rollout restart of listed workloads | Agent re-renders the file; the app must re-read it |
