# Module 2 — Lab Setup (Apple Silicon MacBook + GitHub + AWS)

This module prepares everything the how-tos, examples and drills use. Budget about 60–90 minutes the first time.

**What you will have at the end**

- Local tools: GitHub CLI, linters for workflows (actionlint, zizmor), Docker, k3d/kubectl/helm, Terraform, AWS CLI, Node.js and Python.
- A **public** GitHub repository `gha-lab` with sensible Actions defaults, `staging` and `production` environments.
- The **sample polyglot application**: a Python FastAPI service and a Node.js/TypeScript web frontend, both containerized and tested locally.
- A local **k3d** cluster.
- An AWS profile with a budget alarm (the AWS infrastructure itself is created in Module 4, Example 4).

> **Conventions used everywhere in this course**
> - Your GitHub user or organization: `<you>`; the repository: `<you>/gha-lab`.
> - AWS region `us-east-1`, AWS CLI profile `gha-lab`.
> - Commands run in `zsh` on macOS from the repository root unless stated otherwise.
> - Workflows are checked locally with **actionlint** and **zizmor**, then run for real on GitHub and watched with `gh run watch`. `act` (local execution) is introduced as optional.

---

## 2.1 Why a public repository?

The lab uses a **public** repository on a free GitHub account because:

- Standard GitHub-hosted runners are **free and unlimited** for public repositories (private repositories get 2,000 free minutes/month on GitHub Free).
- **Environment protection rules** (required reviewers) are available on public repositories on the Free plan.
- **Artifact attestations** are available for public repositories on all plans (for private repositories they require GitHub Enterprise Cloud).

Two consequences to respect:

1. **Never put secrets in code or logs** — everyone can read the repository and its run logs.
2. **Never attach a self-hosted runner to a public repository that accepts fork pull requests.** The lab's ARC runner (Example 5) is acceptable only because you are the sole contributor; Drill 13 makes you lock this down. If you prefer extra safety, use a **private** repository for Examples 5–6 (minutes are consumed only by GitHub-hosted jobs; ARC jobs run on your Mac).

---

## 2.2 Base tools

```bash
brew install gh git jq yq mise actionlint zizmor
brew install k3d kubectl helm argocd
brew install awscli
brew install act            # optional: run workflows locally in Docker
```

Pin language runtimes and Terraform with **mise** inside the repository (created in 2.5):

```bash
# run inside ~/gha-lab after 2.5
mise use node@24 python@3.13 terraform@1.15
mise install
echo 'eval "$(mise activate zsh)"' >> ~/.zshrc && source ~/.zshrc   # once
node --version && python --version && terraform version | head -1
```

### Docker runtime

Docker Desktop, OrbStack or Colima. Give it at least 4 CPUs and 6 GB RAM.

```bash
docker run --rm hello-world
```

---

## 2.3 GitHub CLI

```bash
gh auth login                  # GitHub.com, HTTPS, login with a browser
gh auth refresh -s workflow    # pushing files under .github/workflows needs the "workflow" scope
gh auth status
```

> Without the `workflow` scope, `git push` of workflow files over HTTPS with the gh credential helper fails with "refusing to allow an OAuth App to create or update workflow … without workflow scope".

---

## 2.4 AWS account

> **AWS required:** needs a real AWS account (profile `gha-lab`). Skip it while your account isn't ready and come back later.

Use the account and profile from the Terragrunt course, or create a profile now:

```bash
aws configure sso --profile gha-lab      # or: aws configure --profile gha-lab
aws sso login --profile gha-lab
aws sts get-caller-identity --profile gha-lab
```

Budget alarm (skip if you already created one):

```bash
ACCOUNT_ID=$(aws sts get-caller-identity --profile gha-lab --query Account --output text)
EMAIL="you@example.com"
aws budgets create-budget --profile gha-lab --account-id "$ACCOUNT_ID" \
  --budget '{"BudgetName":"gha-lab","BudgetLimit":{"Amount":"10","Unit":"USD"},"TimeUnit":"MONTHLY","BudgetType":"COST"}' \
  --notifications-with-subscribers "[{\"Notification\":{\"NotificationType\":\"ACTUAL\",\"ComparisonOperator\":\"GREATER_THAN\",\"Threshold\":50,\"ThresholdType\":\"PERCENTAGE\"},\"Subscribers\":[{\"SubscriptionType\":\"EMAIL\",\"Address\":\"$EMAIL\"}]}]"
```

**Expected AWS cost for the whole course:** well under $5 if you destroy the stack after Example 4 and the related drills. Two ARM Fargate tasks (0.25 vCPU, 0.5 GB) with public IPs cost roughly $0.03/hour together; ECR storage is cents.

---

## 2.5 Create the repository

```bash
cd ~
gh repo create gha-lab --public --clone --add-readme --description "GitHub Actions CI/CD lab"
cd gha-lab
OWNER=$(gh api user --jq .login); REPO="$OWNER/gha-lab"; echo "$REPO"
```

### Repository settings for Actions

```bash
# 1. GITHUB_TOKEN read-only by default; allow Actions to create PRs (needed by release-please)
gh api -X PUT "repos/$REPO/actions/permissions/workflow" \
  -f default_workflow_permissions=read \
  -F can_approve_pull_request_reviews=true

# 2. Check the result
gh api "repos/$REPO/actions/permissions/workflow"
```

### Environments

```bash
MY_ID=$(gh api user --jq .id)

# staging: no gate
gh api -X PUT "repos/$REPO/environments/staging" >/dev/null

# production: you must approve; only protected branches/tags may deploy
gh api -X PUT "repos/$REPO/environments/production" --input - <<EOF
{
  "reviewers": [{ "type": "User", "id": $MY_ID }],
  "prevent_self_review": false,
  "deployment_branch_policy": { "protected_branches": false, "custom_branch_policies": true }
}
EOF
gh api -X POST "repos/$REPO/environments/production/deployment-branch-policies" -f name=main -f type=branch
gh api -X POST "repos/$REPO/environments/production/deployment-branch-policies" -f name='*-v*' -f type=tag

gh api "repos/$REPO/environments" --jq '.environments[].name'
```

> `prevent_self_review: false` is required in the lab because you are the only reviewer. In a real team set it to `true`.

---

## 2.6 Repository layout

```bash
mkdir -p services/api/app services/api/tests \
         apps/web/src \
         .github/workflows .github/actions \
         infra/aws deploy/k8s deploy/gitops scripts
```

Final layout you will build during the course:

```text
gha-lab/
├── mise.toml
├── services/api/            # Python FastAPI service
├── apps/web/                # Node.js / TypeScript frontend (Vite)
├── .github/
│   ├── workflows/           # CI, release and CD workflows
│   ├── actions/             # composite and JavaScript actions
│   ├── dependabot.yml
│   └── CODEOWNERS
├── infra/aws/               # Terraform: ECR, ECS Fargate, OIDC role
├── deploy/k8s/              # manifests for push-based deploy (ARC)
├── deploy/gitops/           # Kustomize manifests watched by Argo CD
├── release-please-config.json
└── .release-please-manifest.json
```

---

## 2.7 The sample application

### 2.7.1 API — `services/api`

`services/api/app/__init__.py` — empty file:

```bash
touch services/api/app/__init__.py
```

`services/api/app/main.py`

```python
import os

from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware

app = FastAPI(title="gha-lab api")
app.add_middleware(CORSMiddleware, allow_origins=["*"], allow_methods=["GET"])

ITEMS = {
    1: {"id": 1, "name": "keyboard"},
    2: {"id": 2, "name": "monitor"},
    3: {"id": 3, "name": "headphones"},
}


@app.get("/health")
def health() -> dict:
    return {"status": "ok"}


@app.get("/version")
def version() -> dict:
    return {
        "version": os.getenv("APP_VERSION", "dev"),
        "commit": os.getenv("GIT_SHA", "unknown"),
    }


@app.get("/items")
def list_items() -> list[dict]:
    return list(ITEMS.values())


@app.get("/items/{item_id}")
def get_item(item_id: int) -> dict:
    if item_id not in ITEMS:
        raise HTTPException(status_code=404, detail="item not found")
    return ITEMS[item_id]
```

`services/api/tests/test_main.py`

```python
from fastapi.testclient import TestClient

from app.main import app

client = TestClient(app)


def test_health():
    assert client.get("/health").json() == {"status": "ok"}


def test_list_items():
    response = client.get("/items")
    assert response.status_code == 200
    assert len(response.json()) == 3


def test_get_item_not_found():
    assert client.get("/items/999").status_code == 404


def test_version_defaults(monkeypatch):
    monkeypatch.delenv("APP_VERSION", raising=False)
    assert client.get("/version").json()["version"] == "dev"
```

`services/api/requirements.txt`

```text
fastapi>=0.115
uvicorn[standard]>=0.30
```

`services/api/requirements-dev.txt`

```text
-r requirements.txt
pytest>=8
httpx>=0.27
ruff>=0.6
```

`services/api/pyproject.toml`

```toml
[tool.pytest.ini_options]
pythonpath = ["."]

[tool.ruff]
line-length = 100
```

`services/api/version.txt`

```text
0.1.0
```

`services/api/Dockerfile`

```dockerfile
FROM python:3.13-slim
WORKDIR /app
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY app ./app
ARG APP_VERSION=dev
ARG GIT_SHA=unknown
ENV APP_VERSION=${APP_VERSION} GIT_SHA=${GIT_SHA}
USER nobody
EXPOSE 8000
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000"]
```

`services/api/.dockerignore`

```text
tests/
.venv/
__pycache__/
.pytest_cache/
.ruff_cache/
```

Test locally:

```bash
cd services/api
python -m venv .venv && source .venv/bin/activate
pip install -r requirements-dev.txt
ruff check . && pytest -q
docker build -t gha-lab-api:local . && docker run --rm -d -p 8000:8000 --name api gha-lab-api:local
curl -s localhost:8000/items | jq . && docker rm -f api
deactivate && cd ../..
```

### 2.7.2 Web — `apps/web`

`apps/web/package.json`

```json
{
  "name": "gha-lab-web",
  "version": "0.1.0",
  "private": true,
  "type": "module",
  "scripts": {
    "dev": "vite",
    "typecheck": "tsc --noEmit",
    "build": "tsc --noEmit && vite build",
    "test": "vitest run"
  }
}
```

Install the dev dependencies (this pins current versions into `package.json` and creates `package-lock.json`, which CI needs for `npm ci`):

```bash
cd apps/web
npm install --save-dev vite vitest typescript
cd ../..
```

`apps/web/tsconfig.json`

```json
{
  "compilerOptions": {
    "target": "ES2022",
    "module": "ESNext",
    "moduleResolution": "Bundler",
    "lib": ["ES2022", "DOM"],
    "types": ["vite/client"],
    "strict": true,
    "skipLibCheck": true,
    "noEmit": true
  },
  "include": ["src"]
}
```

`apps/web/vite.config.ts`

```ts
import { defineConfig } from "vite";

// BASE_PATH is set in CI for GitHub Pages (served from /<repo>/)
export default defineConfig({
  base: process.env.BASE_PATH ?? "/",
});
```

`apps/web/index.html`

```html
<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>gha-lab</title>
  </head>
  <body>
    <div id="app"></div>
    <script type="module" src="/src/main.ts"></script>
  </body>
</html>
```

`apps/web/src/format.ts`

```ts
export interface Item {
  id: number;
  name: string;
}

export function formatItems(items: Item[]): string[] {
  return [...items]
    .sort((a, b) => a.name.localeCompare(b.name))
    .map((item) => `#${item.id} ${item.name}`);
}
```

`apps/web/src/format.test.ts`

```ts
import { describe, expect, it } from "vitest";
import { formatItems } from "./format";

describe("formatItems", () => {
  it("sorts by name and formats", () => {
    expect(
      formatItems([
        { id: 2, name: "monitor" },
        { id: 1, name: "keyboard" },
      ]),
    ).toEqual(["#1 keyboard", "#2 monitor"]);
  });

  it("handles an empty list", () => {
    expect(formatItems([])).toEqual([]);
  });
});
```

`apps/web/src/main.ts`

```ts
import { formatItems, type Item } from "./format";

const apiUrl: string = import.meta.env.VITE_API_URL ?? "";
const version: string = import.meta.env.VITE_APP_VERSION ?? "dev";

const root = document.querySelector<HTMLDivElement>("#app");
if (root) {
  root.innerHTML = `
    <h1>gha-lab</h1>
    <p>web version: <code>${version}</code></p>
    <ul id="items"><li>loading…</li></ul>`;

  const list = root.querySelector<HTMLUListElement>("#items")!;
  if (!apiUrl) {
    list.innerHTML = "<li>No API configured for this deployment.</li>";
  } else {
    fetch(`${apiUrl}/items`)
      .then((r) => r.json() as Promise<Item[]>)
      .then((items) => {
        list.innerHTML = formatItems(items).map((line) => `<li>${line}</li>`).join("");
      })
      .catch(() => {
        list.innerHTML = "<li>API unavailable.</li>";
      });
  }
}
```

`apps/web/Dockerfile`

```dockerfile
FROM node:24-alpine AS build
WORKDIR /src
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
ARG VITE_API_URL=""
ARG VITE_APP_VERSION=dev
ENV VITE_API_URL=${VITE_API_URL} VITE_APP_VERSION=${VITE_APP_VERSION}
RUN npm run build

FROM nginxinc/nginx-unprivileged:alpine
COPY --from=build /src/dist /usr/share/nginx/html
EXPOSE 8080
```

`apps/web/.dockerignore`

```text
node_modules/
dist/
```

Test locally:

```bash
cd apps/web
npm test && npm run build
docker build -t gha-lab-web:local --build-arg VITE_API_URL=http://localhost:8000 .
docker run --rm -d -p 8081:8080 --name web gha-lab-web:local && open http://localhost:8081
docker rm -f web && cd ../..
```

### 2.7.3 Root files

`.gitignore`

```text
node_modules/
dist/
.venv/
__pycache__/
.pytest_cache/
.ruff_cache/
.terraform/
*.tfstate
*.tfstate.backup
```

`services/api` uses the `version.txt` file and `apps/web` uses `package.json` as their version sources — release-please will update them in Example 3.

Commit:

```bash
git add -A
git commit -m "feat: sample api and web apps"
git push
```

> We use **Conventional Commits** (`feat:`, `fix:`, `chore:`, `ci:`) from the start, so release automation in Example 3 has a clean history.

---

## 2.8 k3d cluster

```bash
k3d cluster create gha-lab --servers 1 --agents 1 -p "8080:80@loadbalancer"
kubectl config current-context        # k3d-gha-lab
kubectl get nodes
```

The bundled **Traefik** ingress controller serves `http://<name>.localtest.me:8080` (`*.localtest.me` always resolves to `127.0.0.1`).

---

## 2.9 Workflow linters

```bash
actionlint --version
zizmor --version
```

- **actionlint** checks workflow syntax, expressions, `needs` references, runner labels, and runs **shellcheck** on `run:` scripts (install `brew install shellcheck` for that part).
- **zizmor** audits workflows for security problems: excessive permissions, template injection, unpinned actions, dangerous triggers, credential persistence.

Usage (from the repository root):

```bash
actionlint                      # all files in .github/workflows
zizmor .github/workflows        # add --pedantic for stricter checks
```

A git pre-commit hook keeps you honest:

```bash
cat > .git/hooks/pre-commit <<'EOF'
#!/usr/bin/env bash
set -e
if git diff --cached --name-only | grep -q '^\.github/'; then
  actionlint
  zizmor --min-severity medium .github/workflows
fi
EOF
chmod +x .git/hooks/pre-commit
```

### Optional: `act`

`act` runs workflows locally in containers, which is useful for fast iteration on scripts. It does not reproduce GitHub-hosted runners exactly (different images, no OIDC, limited service support), so this course always validates on GitHub. If you try it on Apple Silicon:

```bash
act -l                                         # list jobs
act pull_request -j api --container-architecture linux/amd64
```

---

## 2.10 Action versions used in this course

Current major versions as of November 2026. The examples use **major tags for readability**; Example 8 and Drill 14 convert them to SHA pins and a lockfile. Dependabot (Example 8) keeps them current.

| Action | Version |
|---|---|
| `actions/checkout` | v7 |
| `actions/setup-node`, `actions/setup-python` | v7 |
| `actions/cache` | v6 |
| `actions/upload-artifact` / `download-artifact` | v7 / v8 |
| `actions/attest` | v4 |
| `actions/upload-pages-artifact` / `deploy-pages` | v5 / v4 |
| `actions/dependency-review-action` | v4 |
| `dorny/paths-filter` | v4 |
| `docker/setup-buildx-action`, `docker/login-action`, `docker/metadata-action` | v4, v4, v6 |
| `docker/build-push-action` | v7 |
| `aws-actions/configure-aws-credentials` | v6 |
| `aws-actions/amazon-ecr-login` | v2 |
| `aws-actions/amazon-ecs-render-task-definition` / `amazon-ecs-deploy-task-definition` | v1 / v2 |
| `googleapis/release-please-action` | v4 |
| `github/codeql-action` | v4 |

> Before you start, open each action's repository and confirm the latest major version; adjust if a newer one exists. actionlint warns about outdated major versions of popular actions.

---

## 2.11 Smoke test

> **AWS partly required:** Only the `aws sts get-caller-identity --profile gha-lab` line needs AWS; until your account is ready, the other lines passing are enough to continue. Everything else runs locally.

```bash
gh auth status 2>&1 | grep -q workflow && echo "gh: workflow scope OK"
gh api "repos/$REPO/actions/permissions/workflow" --jq .default_workflow_permissions   # read
gh api "repos/$REPO/environments" --jq '.environments[].name'                         # production, staging
docker info --format '{{.ServerVersion}}'
kubectl get ns
aws sts get-caller-identity --profile gha-lab --query Account --output text
actionlint --version && zizmor --version
```

If everything succeeds you are ready for Module 3.
