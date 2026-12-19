# Module 2 — Lab Setup (Apple Silicon MacBook + AWS account)

This module prepares everything the how-tos, examples and drills use. Budget about 60–90 minutes the first time.

**What you will have at the end**

- Terraform, Terragrunt and supporting CLIs installed and pinned.
- A Docker runtime with **LocalStack** (emulated AWS, several "accounts") and a **k3d** Kubernetes cluster.
- AWS CLI profiles for LocalStack accounts and for your real AWS account.
- A budget alarm on the real account.
- The lab repository skeleton `tg-lab/`, under Git.

> **Conventions used everywhere in this course**
> - Region: `us-east-1` (change it in one file if you prefer another).
> - LocalStack accounts: `111111111111` = dev, `222222222222` = prod, `333333333333` = tooling (hub).
> - Real AWS: one account you supply, called `sandbox` in the repository.
> - All commands run in `zsh` on macOS from the repository root unless stated otherwise.

---

## 2.1 Base tools

Install [Homebrew](https://brew.sh) if you do not have it, then:

```bash
# Version managers and general tools
brew install mise jq yq git gh awscli tflint checkov graphviz

# Kubernetes tooling
brew install k3d kubectl helm
```

### Terraform and Terragrunt (pinned)

> ⚠️ Do **not** run `brew install terraform`. The Homebrew core formula is frozen at an old version (1.5.x) because of the licence change. Use HashiCorp's tap or a version manager.

We use **mise** to pin both tools per project, so every student and the CI pipeline run the same versions:

```bash
mkdir -p ~/tg-lab && cd ~/tg-lab
git init

mise use terraform@1.15     # any 1.14+ works; 1.10+ is required for S3 use_lockfile
mise use terragrunt@1       # latest 1.x
mise install

# activate mise in your shell (once)
echo 'eval "$(mise activate zsh)"' >> ~/.zshrc && source ~/.zshrc

terraform version
terragrunt --version
```

This writes a `mise.toml` in the repository; commit it. (Alternative: `brew tap hashicorp/tap && brew install hashicorp/tap/terraform` and `brew install terragrunt`.)

### Tell Terragrunt to use Terraform

Terragrunt's default engine is OpenTofu (`tofu`). We use HashiCorp Terraform, so make it explicit:

```bash
cat >> ~/.zshrc <<'EOF'
export TG_TF_PATH=terraform
export TG_PROVIDER_CACHE=1        # share provider downloads across units
EOF
source ~/.zshrc
```

---

## 2.2 Docker runtime

LocalStack and k3d both need Docker. Any of these work on Apple Silicon: Docker Desktop, OrbStack, or Colima. Verify:

```bash
docker run --rm hello-world
```

Give the runtime at least **4 CPUs and 6 GB RAM** (LocalStack ≈ 1 GB, k3d cluster ≈ 1–2 GB).

---

## 2.3 LocalStack (Hobby plan)

Since March 2026 LocalStack requires an account and an auth token, even for the free tier.

1. Sign up at <https://app.localstack.cloud> and choose the free **Hobby** plan (personal, educational, non-commercial use).
2. Copy your **auth token** from the web app.
3. Store it in your shell (or macOS Keychain + `security find-generic-password` if you prefer):

```bash
echo 'export LOCALSTACK_AUTH_TOKEN="ls-xxxxxxxxxxxxxxxx"' >> ~/.zshrc
source ~/.zshrc
```

4. Create `~/tg-lab/localstack/docker-compose.yml`:

```yaml
services:
  localstack:
    container_name: localstack
    image: localstack/localstack:latest   # LocalStack now uses calendar versions; pin one (e.g. 2026.10) for a stable course
    ports:
      - "127.0.0.1:4566:4566"
    environment:
      - LOCALSTACK_AUTH_TOKEN=${LOCALSTACK_AUTH_TOKEN:?LOCALSTACK_AUTH_TOKEN is not set}
      - SERVICES=s3,sts,iam,sqs,dynamodb,kms,ssm
      - PERSISTENCE=0
    volumes:
      - "/var/run/docker.sock:/var/run/docker.sock"
```

5. Start and check:

```bash
docker compose -f localstack/docker-compose.yml up -d
curl -s http://localhost:4566/_localstack/health | jq '.services | {s3, sts, iam, sqs, dynamodb}'
```

All listed services should report `available` or `running`.

> **What LocalStack does and does not do in this lab.** It emulates the AWS APIs we use and keeps separate data per **account ID**, which it takes from the access key ID when that key is a 12-digit number. The Hobby plan does **not** enforce IAM permissions, so an assumed role always "works". We use LocalStack to practise structure, wiring and orchestration; permission behaviour is practised on real AWS.

---

## 2.4 AWS CLI profiles

### LocalStack "accounts"

`~/.aws/config` (append):

```ini
[profile ls-dev]
region = us-east-1
endpoint_url = http://localhost:4566
output = json

[profile ls-prod]
region = us-east-1
endpoint_url = http://localhost:4566
output = json

[profile ls-tooling]
region = us-east-1
endpoint_url = http://localhost:4566
output = json
```

`~/.aws/credentials` (append):

```ini
[ls-dev]
aws_access_key_id = 111111111111
aws_secret_access_key = test

[ls-prod]
aws_access_key_id = 222222222222
aws_secret_access_key = test

[ls-tooling]
aws_access_key_id = 333333333333
aws_secret_access_key = test
```

Check that LocalStack sees three different accounts:

```bash
for p in ls-dev ls-prod ls-tooling; do
  aws sts get-caller-identity --profile $p --query Account --output text
done
# 111111111111
# 222222222222
# 333333333333
```

### Your real AWS account

> **AWS required:** needs a real AWS account (profile `tg-lab`). Skip it while your account isn't ready and come back later.

Recommended: **IAM Identity Center (SSO)** with a permission set that has `AdministratorAccess` for the sandbox account.

```bash
aws configure sso --profile tg-lab
# SSO start URL, region, account, role ... → profile "tg-lab"
aws sso login --profile tg-lab
aws sts get-caller-identity --profile tg-lab
```

Alternative (simpler, less secure): an IAM user with access keys, `aws configure --profile tg-lab`. If you do this, enable MFA and delete the keys after the course.

Write down your 12-digit account ID — you will put it in `live/aws/sandbox/account.hcl`.

### Budget guard (do this now)

> **AWS required:** needs a real AWS account (profile `tg-lab`). Skip it while your account isn't ready and come back later.

```bash
ACCOUNT_ID=$(aws sts get-caller-identity --profile tg-lab --query Account --output text)
EMAIL="you@example.com"

aws budgets create-budget --profile tg-lab --account-id "$ACCOUNT_ID" \
  --budget '{"BudgetName":"tg-lab","BudgetLimit":{"Amount":"10","Unit":"USD"},"TimeUnit":"MONTHLY","BudgetType":"COST"}' \
  --notifications-with-subscribers "[{\"Notification\":{\"NotificationType\":\"ACTUAL\",\"ComparisonOperator\":\"GREATER_THAN\",\"Threshold\":50,\"ThresholdType\":\"PERCENTAGE\"},\"Subscribers\":[{\"SubscriptionType\":\"EMAIL\",\"Address\":\"$EMAIL\"}]}]"
```

**Expected course cost on real AWS:** a few US dollars, provided you destroy resources at the end of each drill. The only meaningful costs are an optional NAT gateway (~$0.045/hour), a `t4g.nano` instance (~$0.004/hour), a public IPv4 address (~$0.005/hour) and cents of S3.

---

## 2.5 k3d cluster

```bash
k3d cluster create tg-lab \
  --servers 1 --agents 1 \
  -p "8080:80@loadbalancer"

kubectl config current-context        # k3d-tg-lab
kubectl get nodes
kubectl -n kube-system get deploy traefik   # bundled ingress controller
```

k3d ships k3s with the **Traefik** ingress controller enabled. Port `8080` on your Mac maps to port 80 of the cluster load balancer, so any Ingress with host `<name>.localtest.me` is reachable at `http://<name>.localtest.me:8080` (`*.localtest.me` is a public DNS name that always resolves to `127.0.0.1`).

---

## 2.6 Repository skeleton

```bash
cd ~/tg-lab
mkdir -p modules catalog/units catalog/stacks \
         live/localstack live/aws live/k3d \
         scripts .github/workflows

cat > .gitignore <<'EOF'
.terragrunt-cache/
.terragrunt-stack/
.terraform/
*.tfstate
*.tfstate.backup
.state/
crash.log
report*.json
plans/
EOF

git add -A && git commit -m "lab skeleton"
```

Final layout you will build up during the course:

```text
tg-lab/
├── mise.toml
├── localstack/docker-compose.yml
├── modules/                    # plain Terraform modules (generic, reusable)
├── catalog/
│   ├── units/                  # unit templates for explicit stacks
│   └── stacks/                 # stack templates
├── live/
│   ├── root.hcl                # shared by every unit
│   ├── localstack/
│   │   ├── target.hcl          # backend + provider for LocalStack
│   │   ├── dev/  (account.hcl, us-east-1/region.hcl, units…)
│   │   ├── prod/
│   │   └── tooling/
│   ├── aws/
│   │   ├── target.hcl          # backend + provider for real AWS
│   │   └── sandbox/ (account.hcl, us-east-1/…, global/…)
│   └── k3d/
│       ├── target.hcl          # local backend + kubernetes/helm providers
│       └── lab/ (account.hcl, units…)
├── scripts/
└── .github/workflows/
```

> `get_repo_root()` (used in many examples) requires the directory to be a Git repository — that is why we ran `git init` first.

---

## 2.7 Smoke test

> **AWS partly required:** Only the last line (`aws sts get-caller-identity --profile tg-lab`) needs AWS; until your account is ready, five passing lines are enough to continue. Everything else runs locally.

```bash
terraform version | head -1                       # Terraform v1.15.x
terragrunt --version                              # terragrunt version v1.x
echo $TG_TF_PATH                                  # terraform
curl -s localhost:4566/_localstack/health | jq -r '.services.s3'
kubectl get ns
aws sts get-caller-identity --profile tg-lab --query Account --output text
```

If all six lines succeed, you are ready for Module 3.

## 2.8 Daily start / stop

> **AWS partly required:** Only `aws sso login --profile tg-lab` needs AWS; leave it out until your account is ready. Everything else runs locally.

```bash
# start
docker compose -f localstack/docker-compose.yml up -d
k3d cluster start tg-lab
aws sso login --profile tg-lab

# stop (LocalStack data is NOT persisted — destroy units first or accept losing state)
docker compose -f localstack/docker-compose.yml down
k3d cluster stop tg-lab
```

> Because `PERSISTENCE=0`, stopping LocalStack wipes the emulated resources **and the state buckets stored in it**. Always run the drill's clean-up step before stopping, or simply restart from scratch — that is a useful exercise in itself.
