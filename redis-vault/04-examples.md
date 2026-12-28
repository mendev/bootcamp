# Examples

Six complete scenarios. Each has a goal, the run, what to check, a discussion and clean-up. Run from `redis-vault/lab` after Part A of the how-tos.

> **AWS:** not used. Everything runs locally.

| # | Example | Track | Needs |
|---|---|---|---|
| 1 | Stop a cache stampede and measure the hit ratio | Dev | A6 |
| 2 | Sentinel failover under load | Ops | B4 |
| 3 | Cluster: hash tags, resharding and a failed primary | Both | B5 |
| 4 | Vault Raft: lose the leader, lose quorum, restore a snapshot | Ops | B6 |
| 5 | Redis over TLS with short-lived certificates from Vault PKI | Both | B7 |
| 6 | Kubernetes: rotate the Redis password with VSO, encrypt with Transit | Both | B11 |

---

## Example 1 — Stop a cache stampede and measure the hit ratio (Dev)

**Goal.** Show what happens when a popular key expires under load, fix it with a lock, and measure the hit ratio of a realistic read pattern.

**Run.**

```bash
docker compose --profile app up -d --build
LOCK=off N=100 scripts/stampede.sh 42
LOCK=on  N=100 scripts/stampede.sh 42
```

Then a read pattern where a few products are popular (80 % of requests go to 10 products):

```bash
curl -s -X POST http://127.0.0.1:3000/stats/reset >/dev/null
for i in $(seq 1 400); do
  if [ $((RANDOM % 10)) -lt 8 ]; then id=$((RANDOM % 10 + 1)); else id=$((RANDOM % 900 + 100)); fi
  echo "http://127.0.0.1:3000/products/$id"
done | xargs -P 20 -n 1 curl -fsS -o /dev/null
curl -s http://127.0.0.1:3000/stats | jq
scripts/rcli info stats | grep -E 'keyspace_(hits|misses)'
```

**Check.**

| Run | Expected |
|---|---|
| `LOCK=off` | `dbCalls` close to 100: every concurrent miss hits the database |
| `LOCK=on` | `dbCalls` = 1, `lockWaits` ≈ 99 |
| Popular-items pattern | `hitRatio` roughly 0.6–0.8: popular items hit, the long tail misses |

`keyspace_hits` and `keyspace_misses` from Redis count every `GET`, including the polling of lock waiters, so they differ from the app's numbers. Use the app's own metrics for the business hit ratio and Redis's for capacity planning.

**Discussion.**

- The lock trades latency for database load: waiters take up to one load time longer.
- If the loader crashes, the lock expires after 5 s (`EX 5`). Keep the lock TTL a little longer than the slowest normal load.
- A short TTL on a hot key makes stampedes more frequent. TTL jitter spreads expiries of keys written together, but does not help one hot key; the lock does.
- Try `PRODUCT_TTL=5` in `compose.yaml` and watch `dbCalls` grow during the popular-items loop.

**Clean-up.** `docker compose --profile app stop app`

---

## Example 2 — Sentinel failover under load (Ops)

**Goal.** See Sentinel detect a failed primary, promote a replica, and what clients experience.

**Run.** Terminal 1, a writer that asks Sentinel for the primary on every iteration:

```bash
docker compose --profile sentinel up -d redis-s1 redis-s2 redis-s3 sentinel-1 sentinel-2 sentinel-3
docker compose exec sentinel-1 sh -c '
  while true; do
    M=$(redis-cli -p 26379 sentinel get-master-addr-by-name mymaster | head -1)
    R=$(redis-cli -h "$M" -a lab-only-sentinel-pw --no-auth-warning incr shop:counter 2>&1)
    echo "$(date +%T) $M $R"; sleep 0.5
  done'
```

Terminal 2, freeze the primary (a hung server is harder to detect than a dead one):

```bash
docker compose pause redis-s1
docker compose logs -f sentinel-1 | grep -E 'sdown|odown|switch-master|elected-leader'
```

After the switch, bring the old primary back:

```bash
docker compose unpause redis-s1
docker compose exec redis-s1 redis-cli --no-auth-warning -a lab-only-sentinel-pw info replication | grep -E 'role|master_host'
```

**Check.**

- The writer prints errors or hangs for about 5–10 s (`down-after-milliseconds 5000` plus election and promotion), then continues against a new IP.
- The sentinel log shows `+sdown`, `+odown … #quorum 2/2`, `+elected-leader`, `+switch-master`.
- The unpaused `redis-s1` comes back as a **replica** of the new primary.
- Compare the counter value before and after: the last increments sent to the frozen primary may be missing.

**Discussion.**

- Why the writer asks Sentinel each time: Sentinel-aware clients (node-redis `createSentinel`, redis-py `Sentinel`) do this for you and reconnect on failover. A client with a hard-coded primary address keeps failing.
- `min-replicas-to-write 1` made the frozen primary reject writes after 10 s without replica ACKs, so it could not silently accept a long stream of writes that would be lost.
- With two data nodes only, a single failure could leave no replica for this rule; run at least one primary and two replicas.
- A real deployment spreads the three sentinels over three failure domains. Here they all share one Docker host.

**Clean-up.** `docker compose --profile sentinel down`

---

## Example 3 — Cluster: hash tags, resharding and a failed primary (Both)

**Goal.** Load data, move slots between primaries online, and watch a replica take over a failed primary.

**Run.**

```bash
docker compose --profile cluster up -d
C="docker compose exec -T redis-c1 redis-cli --no-auth-warning -a lab-only-cluster-pw"
seq 1 1000 | awk '{print "SET shop:k:"$1" v"$1}' | $C -c > /dev/null
for n in 1 2 3 4 5 6; do echo -n "redis-c$n "; docker compose exec redis-c$n redis-cli --no-auth-warning -a lab-only-cluster-pw role | head -1; done
$C --cluster check 10.250.1.11:6379 | grep keys
```

Hash tags keep a shopping cart in one slot:

```bash
$C -c hset '{shop:cart:7}:items' sku-1 2 sku-9 1
$C -c set '{shop:cart:7}:total' 4200
$C cluster keyslot '{shop:cart:7}:items'; $C cluster keyslot '{shop:cart:7}:total'   # same number
```

Move 1,000 slots from the first primary to the second (online):

```bash
FROM=$($C -h 10.250.1.11 cluster myid | tr -d '\r'); TO=$($C -h 10.250.1.12 cluster myid | tr -d '\r')
$C --cluster reshard 10.250.1.11:6379 --cluster-from "$FROM" --cluster-to "$TO" --cluster-slots 1000 --cluster-yes > /dev/null
$C --cluster check 10.250.1.11:6379 | grep -E 'keys|OK'
```

Fail a primary (pick one that `role` reported as `master`, here redis-c3):

```bash
docker compose stop redis-c3
sleep 10
$C cluster info | grep cluster_state       # ok again: its replica was promoted
$C --cluster check 10.250.1.11:6379 | grep -E 'M:|keys'
docker compose start redis-c3              # rejoins as a replica
```

**Check.**

- `--cluster check` reports `[OK] 1000 keys in 3 masters` (plus the cart keys) before and after the reshard; the slot counts change to 4461 / 6462 / 5461.
- During the stop, `cluster_state` may show `fail` for a few seconds (`cluster-node-timeout 5000`), then `ok`.
- After the restart, `redis-c3` reports `role` = `slave`.

**Discussion.**

- Developers: `-c` (and cluster-aware clients) follow `MOVED`; during a reshard they also handle `ASK`. Clients that cache the slot map must refresh it.
- `CROSSSLOT` errors in production usually mean the key design missed a hash tag. Too many keys under one tag create a hot shard.
- Ops: resharding moves keys one by one with `MIGRATE`; big keys make it slow and block. Run `--bigkeys` first.
- Losing a primary **and** its replica loses those slots; by default the whole cluster stops accepting queries (`cluster-require-full-coverage yes`).

**Clean-up.** `docker compose --profile cluster down -v`

---

## Example 4 — Vault Raft: lose the leader, lose quorum, restore a snapshot (Ops)

**Goal.** Practice the three things that matter for Vault HA: failover, quorum loss and backup restore.

**Run.** Start and initialize the cluster as in B6, then:

```bash
export VAULT_ADDR=http://127.0.0.1:8210 VAULT_TOKEN=$(jq -r .root_token .secrets/ha-init.json)
vault secrets enable -path=secret kv-v2
vault kv put secret/shop/redis password=before-snapshot
vault operator raft snapshot save .secrets/ha.snap
vault operator raft list-peers
```

Lose the leader:

```bash
docker compose stop vault-1
export VAULT_ADDR=http://127.0.0.1:8220
sleep 10; vault operator raft list-peers     # vault-2 or vault-3 is leader; vault-1 still listed
vault kv put secret/shop/redis password=after-failover     # writes still work: 2 of 3
docker compose start vault-1                 # rejoins and auto-unseals
```

Lose quorum:

```bash
docker compose stop vault-1 vault-3
vault kv get secret/shop/redis               # times out or errors: no leader
vault status | grep -E 'HA Mode|Raft'
docker compose start vault-1 vault-3
sleep 10; vault kv get -field=password secret/shop/redis   # after-failover
```

Restore the snapshot:

```bash
vault operator raft snapshot restore .secrets/ha.snap
sleep 5; vault kv get -field=password secret/shop/redis    # before-snapshot
```

**Check.**

| Step | Expected |
|---|---|
| Leader stopped | New leader within seconds; writes succeed |
| Two nodes stopped | No reads or writes on the survivor; `HA Mode` standby, no active node |
| Snapshot restored | The secret is back to `before-snapshot` on all nodes |

**Discussion.**

- A three-node cluster survives one failure; five nodes survive two. Never run two nodes: one failure stops everything, as with one.
- `snapshot restore` replaces **all** data, including tokens and leases created after the snapshot. Tokens issued after the snapshot stop working.
- Restoring into a different cluster (disaster recovery) needs `-force` and the same seal (here: the same transit key).
- Schedule snapshots (cron or Vault Enterprise automated snapshots), store them off-cluster and encrypted, and test restores like this one regularly.

**Clean-up.** `docker compose --profile vault-ha down -v; rm .secrets/ha-init.json .secrets/ha.snap; export VAULT_ADDR=http://127.0.0.1:8200; unset VAULT_TOKEN`

---

## Example 5 — Redis over TLS with short-lived certificates from Vault PKI (Both)

**Goal.** Run Redis with certificates that expire in minutes, renew them automatically, and connect the app over TLS.

**Run.**

```bash
scripts/pki-setup.sh
scripts/pki-issue.sh 5m
docker compose --profile tls up -d --build redis-tls app-tls
curl -s -o /dev/null -w '%{http_code}\n' http://127.0.0.1:3002/products/1     # 200
openssl x509 -in .secrets/tls/redis.crt -noout -enddate
```

A renewal loop: issue every 2 minutes, reload in Redis (in production this is Vault Agent with a `pkiCert` template, cert-manager, or VSO `VaultPKISecret`):

```bash
while true; do
  scripts/pki-issue.sh 5m >/dev/null
  docker compose exec redis-tls sh -c 'redis-cli -h redis-tls -p 6380 --tls --cacert /tls/ca-chain.crt \
    --no-auth-warning --user ops --pass "$REDIS_OPS_PASSWORD" config set tls-cert-file /tls/redis.crt'
  openssl x509 -in .secrets/tls/redis.crt -noout -enddate
  sleep 120
done
```

In another terminal, watch new connections succeed across renewals:

```bash
while true; do openssl s_client -connect 127.0.0.1:6380 -CAfile .secrets/tls/ca-chain.crt </dev/null 2>/dev/null \
  | grep -E 'NotAfter|Verify return'; sleep 30; done
```

Stop the renewal loop, wait 6 minutes, then try again.

**Check.**

- While renewing: `Verify return code: 0 (ok)` and a `NotAfter` that moves forward.
- After the loop stops: new TLS connections fail with an expired-certificate error. The app's existing connection keeps working until it reconnects, because certificates are checked at the handshake only.
- `vault list pki_int/certs` shows one serial per issue.

**Discussion.**

- Short TTLs make revocation almost unnecessary, but every renewal path must work and be monitored. Alert on certificate expiry, not only on errors.
- `tls-auth-clients yes` adds mutual TLS: clients need certificates too, issued by another role (for example `redis-client`) with `client_flag=true`.
- Many certificates per day fill the PKI storage: set `no_store=true` on high-volume roles, and run `vault write pki_int/tidy tidy_cert_store=true safety_buffer=72h`.

**Clean-up.** Stop the loops. `docker compose --profile tls down`

---

## Example 6 — Kubernetes: rotate the Redis password with VSO, encrypt with Transit (Both)

**Goal.** Change a secret in Vault and see it reach Redis and the app in Kubernetes without manual steps.

**Run.** After B11 (Vault, VSO, Redis and the app running in k3d, port-forwards open):

```bash
export VAULT_ADDR=http://127.0.0.1:18200 VAULT_TOKEN=lab-only-root
curl -s http://127.0.0.1:3080/customers/7 | jq .email
kubectl -n shop exec redis-0 -- sh -c 'redis-cli --no-auth-warning --user ops --pass "$OPS_PASSWORD" get shop:customer:7'
```

The cached value holds `vault:v1:…` for the e-mail.

Watch availability while rotating (terminal 2):

```bash
while true; do printf '%s %s\n' "$(date +%T)" "$(curl -s -o /dev/null -w '%{http_code}' http://127.0.0.1:3080/products/42)"; sleep 1; done
```

Rotate (terminal 1):

```bash
vault kv put secret/shop/redis username=shop password="rotated-$(date +%s)"
kubectl -n shop get events --watch | grep -iE 'vault|rollout|Killing|Started'
```

**Check.**

- Within about 30 s (`refreshAfter`), VSO updates the `shop-redis` Secret and restarts the `redis` StatefulSet and `shop-app` Deployment (events from the VaultStaticSecret).
- `kubectl -n shop get secret shop-redis -o jsonpath='{.data.password}' | base64 -d` shows the new password.
- The loop shows a short run of errors or failed requests (`000` or `500`) while Redis restarts. The port-forward may need to be restarted, because it is bound to a pod that was replaced.
- After the restart, products load again; the cached customer still decrypts (Transit is independent of the Redis password).

**Discussion.**

- Restarting Redis on every rotation causes an outage and empties a cache without persistence. Redis ACL users can hold **two passwords at once**: add the new one, roll the app, remove the old one. Drill 9 builds this.
- VSO stores the password in a Kubernetes Secret: protect Secrets with RBAC and encryption at rest, or use the Agent Injector or CSI driver (B12) to avoid them.
- VSO 2.0 removed the `kube-rbac-proxy` sidecar; if you scrape VSO metrics, the `container` label is now `manager`.

**Clean-up.** `kubectl delete namespace shop`, or `k3d cluster delete rv-lab` to remove everything.
