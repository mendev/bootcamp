# Lab Setup

Everything runs on your laptop: Docker Compose for the first parts, a k3d cluster for the Kubernetes part. No cloud account is needed and nothing costs money.

> **AWS:** not used in this course. Every part runs locally.

**Platform.** Written for an Apple Silicon Mac with Homebrew. All images are multi-architecture, so Linux and Windows (WSL 2 with Docker Desktop) work too; use your package manager instead of Homebrew.

---

## 1. Tools

| Tool | Why | Install (macOS) |
|---|---|---|
| Docker runtime | Containers for every lab part | OrbStack or Docker Desktop |
| Docker Compose v2 | Starts the lab services | Included with OrbStack / Docker Desktop |
| Vault CLI | Talks to every Vault in the lab | `brew tap hashicorp/tap && brew install hashicorp/tap/vault` |
| jq | Lab scripts parse Vault JSON | `brew install jq` |
| openssl | Inspect certificates | Included with macOS (LibreSSL) or `brew install openssl` |
| redis-cli (optional) | Talk to Redis from the host | `brew install redis` (you can also use `scripts/rcli`, which runs inside the container) |
| k3d, kubectl, Helm | Kubernetes part (How-to B11, Example 6) | `brew install k3d kubectl helm` |
| Node.js 24 (optional) | Run the developer app outside a container | `brew install node@24` |

**Memory.** Give the Docker VM at least 6 GB. The Sentinel, Cluster and Vault HA profiles together start 15 containers; run one profile at a time.

## 2. Versions

| Component | Version used | Checked |
|---|---|---|
| Redis Open Source (image `redis:8.10`) | 8.10.x | December 2026 |
| HashiCorp Vault (image `hashicorp/vault:2.2.2`, CLI) | 2.2.2 | December 2026 |
| Vault Helm chart (`hashicorp/vault`) | 0.34.0 or newer (pin what `helm search repo` shows) | December 2026 |
| Vault Secrets Operator chart | 2.0.0 | December 2026 |
| k3d | 5.9.x | December 2026 |
| Node.js (app image `node:24-alpine`) | 24 LTS | December 2026 |
| node-redis (`redis` npm package) | 5.x | December 2026 |

Redis 8.12 was a release candidate in October 2026, and Vault patch releases arrive often. Check for a newer patch before you start and update the two image lines at the top of `lab/compose.yaml` (`x-redis-image`, `x-vault-image`).

## 3. Repository layout

```text
redis-vault/
├── 00-README.md … 07-notebooklm-prompts.md
└── lab/
    ├── compose.yaml          all Compose services, grouped by profile
    ├── .env.example          lab passwords → copy to .env
    ├── redis/                core Redis: config, ACL start script, TLS config
    ├── sentinel/             primary/replica config, sentinel.conf
    ├── cluster/              cluster node config, create.sh
    ├── vault/                single Vault server (Raft, Shamir)
    ├── vault-ha/             3-node Vault cluster (Raft, transit auto-unseal)
    ├── agent/                Vault Agent config
    ├── policies/             admin, shop-app, dev policies
    ├── scripts/              init, bootstrap, PKI, rcli, stampede, k8s setup
    ├── app/                  Shop API (TypeScript on Node 24)
    └── k8s/                  Helm values and manifests for k3d
```

Secrets that the scripts create go to `lab/.secrets/`, which is in `.gitignore`. Never commit it.

## 4. Environment

```bash
cd redis-vault/lab
cp .env.example .env
# Edit .env: choose four different lab passwords
export VAULT_ADDR=http://127.0.0.1:8200
```

Add `export VAULT_ADDR=http://127.0.0.1:8200` to your shell profile, or run it in each new terminal.

## 5. Smoke test

```bash
docker compose up -d                 # redis + vault
docker compose ps                    # redis healthy, vault running
scripts/rcli ping                    # PONG
scripts/vault-init.sh                # initializes, unseals, enables audit
scripts/vault-bootstrap.sh           # KV, Transit, policies, users, AppRole
vault login -method=userpass username=ops   # password: VAULT_OPS_PASSWORD from .env
vault kv get secret/shop/redis
```

Expected: `scripts/rcli ping` prints `PONG`, `vault status` shows `Sealed false`, and `vault kv get` shows the `shop` user and password.

Then build and start the developer app:

```bash
docker compose --profile app up -d --build
curl -i http://127.0.0.1:3000/products/42    # X-Cache: db, about 200 ms
curl -i http://127.0.0.1:3000/products/42    # X-Cache: cache, about 1 ms
```

## 6. Kubernetes part (later)

You need this only for How-to B11 and Example 6.

```bash
k3d cluster create rv-lab --agents 1
kubectl get nodes
helm repo add hashicorp https://helm.releases.hashicorp.com
helm repo update
helm search repo hashicorp/vault              # note the chart versions
```

## 7. Stopping and cleaning up

| Goal | Command |
|---|---|
| Stop, keep data | `docker compose --profile '*' stop` |
| Remove containers, keep data | `docker compose --profile '*' down` |
| Remove everything, including Vault data | `docker compose --profile '*' down -v` and `rm -rf .secrets` |
| Remove the k3d cluster | `k3d cluster delete rv-lab` |

After `down -v`, Vault must be initialized again (`scripts/vault-init.sh`, `scripts/vault-bootstrap.sh`).

## 8. Troubleshooting

| Symptom | Cause and fix |
|---|---|
| `scripts/vault-init.sh` waits forever | Vault is not running: `docker compose logs vault` |
| `vault login` → `permission denied` | Wrong password, or the bootstrap did not run |
| App logs `WRONGPASS` | Redis and Vault hold different passwords: re-run `scripts/vault-bootstrap.sh`, or see Drill 9 |
| App logs `Vault … HTTP 400 invalid role or secret ID` | The secret ID expired (24 h): re-run `scripts/vault-bootstrap.sh` |
| `NOREPLICAS Not enough good replicas to write` in the Sentinel lab | Replicas are still syncing after start; retry after a few seconds |
| Vault HA nodes stay sealed after a Docker restart | The dev-mode unsealer lost its key (by design). `docker compose --profile vault-ha down -v` and start again |
| Port already in use | Another local Redis or Vault: stop it, or change the published port in `compose.yaml` |
