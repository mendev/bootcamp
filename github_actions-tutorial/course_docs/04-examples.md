# Module 4 — Worked Examples

Eight complete examples that build on the foundation from Module 3 Part A (the `CI` workflow and the `main` ruleset). Each example adds files to the same `gha-lab` repository and ends with verification steps.

| # | Example | Target | Concepts |
|---|---|---|---|
| 1 | Build, publish and attest images | GHCR | reusable workflow, Buildx cache, metadata, SBOM, attestations, smoke test |
| 2 | Static site CD | GitHub Pages | Pages artifacts, `github-pages` environment, path triggers |
| 3 | Release automation | GitHub Releases + GHCR | release-please (monorepo), Conventional Commits, promote image by digest, GITHUB_TOKEN trigger rules |
| 4 | Container CD to AWS | ECS Fargate | Terraform, OIDC roles per environment, staging auto-deploy, production approval, reusable deploy workflow |
| 5 | Push-based CD to Kubernetes | k3d via ARC | self-hosted ephemeral runners, RBAC, `workflow_run` |
| 6 | Pull-based CD (GitOps) | k3d via Argo CD | manifest updates, deploy branch, no cluster credentials in CI |
| 7 | Custom actions | — | JavaScript action, composite action, dynamic matrix over a reusable workflow |
| 8 | Security hardening pass | — | permissions, zizmor, SHA pins + lockfile, CODEOWNERS, Dependabot, CodeQL, script injection |

Conventions: `<you>` is your GitHub login (lowercase it if it has capitals), `REPO=<you>/gha-lab`. Every change goes through a PR because of the ruleset (except where an example says otherwise).

---

## Example 1 — Build, publish and attest images (GHCR)

### Goal

On every push to `main` that touches an app, build its image once, push it to GHCR tagged with the full commit SHA, generate an SBOM and provenance, smoke-test the API image, and expose the **digest** for later deployment.

### The reusable build workflow

`.github/workflows/_build-image.yml`

```yaml
name: Build image (reusable)

on:
  workflow_call:
    inputs:
      image:
        description: Image name under ghcr.io/<owner>/<repo>/
        type: string
        required: true
      context:
        description: Docker build context
        type: string
        required: true
      build-args:
        description: Extra build args, one KEY=VALUE per line
        type: string
        default: ""
      smoke-port:
        description: Container port to smoke-test with GET /health (0 = skip)
        type: number
        default: 0
    outputs:
      name:
        description: Fully qualified image name (no tag)
        value: ${{ jobs.build.outputs.name }}
      digest:
        description: Image digest (sha256:...)
        value: ${{ jobs.build.outputs.digest }}

permissions: {}

jobs:
  build:
    name: Build ${{ inputs.image }}
    runs-on: ubuntu-latest
    timeout-minutes: 20
    permissions:
      contents: read
      packages: write
      id-token: write
      attestations: write
      artifact-metadata: write
    outputs:
      name: ${{ steps.name.outputs.name }}
      digest: ${{ steps.push.outputs.digest }}
    steps:
      - uses: actions/checkout@v7
        with:
          persist-credentials: false

      - name: Compute lowercase image name
        id: name
        env:
          REPOSITORY: ${{ github.repository }}
          IMAGE: ${{ inputs.image }}
        run: echo "name=ghcr.io/${REPOSITORY,,}/${IMAGE}" >> "$GITHUB_OUTPUT"

      - uses: docker/setup-buildx-action@v4

      - uses: docker/login-action@v4
        with:
          registry: ghcr.io
          username: ${{ github.actor }}
          password: ${{ secrets.GITHUB_TOKEN }}

      - id: meta
        uses: docker/metadata-action@v6
        with:
          images: ${{ steps.name.outputs.name }}
          tags: |
            type=sha,format=long
            type=raw,value=main,enable={{is_default_branch}}

      - id: push
        uses: docker/build-push-action@v7
        with:
          context: ${{ inputs.context }}
          push: true
          sbom: true
          provenance: mode=max
          tags: ${{ steps.meta.outputs.tags }}
          labels: ${{ steps.meta.outputs.labels }}
          cache-from: type=gha,scope=${{ inputs.image }}
          cache-to: type=gha,scope=${{ inputs.image }},mode=max
          build-args: |
            GIT_SHA=${{ github.sha }}
            ${{ inputs.build-args }}

      - name: Smoke test
        if: inputs.smoke-port > 0
        env:
          REF: ${{ steps.name.outputs.name }}@${{ steps.push.outputs.digest }}
          PORT: ${{ inputs.smoke-port }}
        run: |
          docker run -d --name smoke -p "8000:${PORT}" "$REF"
          for i in $(seq 1 30); do
            if curl -fs localhost:8000/health; then echo; docker rm -f smoke; exit 0; fi
            sleep 1
          done
          docker logs smoke; exit 1

      - uses: actions/attest@v4
        with:
          subject-name: ${{ steps.name.outputs.name }}
          subject-digest: ${{ steps.push.outputs.digest }}
          push-to-registry: true

      - name: Summary
        env:
          NAME: ${{ steps.name.outputs.name }}
          DIGEST: ${{ steps.push.outputs.digest }}
          TAGS: ${{ steps.meta.outputs.tags }}
        run: |
          {
            echo "### Image \`$NAME\`"
            echo "- digest: \`$DIGEST\`"
            echo "- tags:"
            echo "$TAGS" | sed 's/^/  - `/; s/$/`/'
          } >> "$GITHUB_STEP_SUMMARY"
```

### The caller

`.github/workflows/images.yml`

```yaml
name: Images

on:
  push:
    branches: [main]
    paths:
      - "services/api/**"
      - "apps/web/**"
      - ".github/workflows/images.yml"
      - ".github/workflows/_build-image.yml"
  workflow_dispatch:

permissions: {}

concurrency:
  group: images-${{ github.ref }}
  cancel-in-progress: false

jobs:
  api:
    uses: ./.github/workflows/_build-image.yml
    permissions:
      contents: read
      packages: write
      id-token: write
      attestations: write
      artifact-metadata: write
    with:
      image: api
      context: services/api
      smoke-port: 8000

  web:
    uses: ./.github/workflows/_build-image.yml
    permissions:
      contents: read
      packages: write
      id-token: write
      attestations: write
      artifact-metadata: write
    with:
      image: web
      context: apps/web
      build-args: |
        VITE_API_URL=http://api.localtest.me:8080
```

### Run

```bash
git switch -c ci/images
git add .github/workflows/_build-image.yml .github/workflows/images.yml
git commit -m "ci: build, publish and attest images"
git push -u origin HEAD && gh pr create --fill && gh pr checks --watch
gh pr merge --squash --delete-branch
gh run watch $(gh run list --workflow images.yml --limit 1 --json databaseId --jq '.[0].databaseId')
```

Make both packages public (needed by k3d and ECS later):
GitHub → your profile → **Packages** → `gha-lab/api` → **Package settings** → **Change visibility** → Public. Repeat for `gha-lab/web`.

### Verify

```bash
SHA=$(git rev-parse origin/main)
docker pull ghcr.io/<you>/gha-lab/api:sha-$SHA
docker buildx imagetools inspect ghcr.io/<you>/gha-lab/api:sha-$SHA --format '{{json .SBOM}}' | head -c 300; echo
gh attestation verify oci://ghcr.io/<you>/gha-lab/api:sha-$SHA --owner <you>
```

### Discussion

- **Why a reusable workflow?** Two images, one definition. Fixes and improvements happen once.
- **Why permissions on the caller job?** A reusable workflow can never get more permissions than the calling job grants.
- **Why `persist-credentials: false`?** The build never needs to push to Git, so the token should not remain on disk.
- **Why the digest?** Tags move; the digest identifies exactly the bytes that were smoke-tested and attested. Every deployment in this course uses it (or the immutable `sha-<commit>` tag).

---

## Example 2 — Static site CD to GitHub Pages

### Goal

Publish the web frontend to `https://<you>.github.io/gha-lab/` whenever it changes on `main`.

### Enable Pages

```bash
gh api -X POST "repos/$REPO/pages" -f build_type=workflow
```

### Workflow

`.github/workflows/pages.yml`

```yaml
name: Pages

on:
  push:
    branches: [main]
    paths: ["apps/web/**", ".github/workflows/pages.yml"]
  workflow_dispatch:

permissions: {}

concurrency:
  group: pages
  cancel-in-progress: false

jobs:
  build:
    runs-on: ubuntu-latest
    timeout-minutes: 10
    permissions:
      contents: read
    defaults:
      run:
        working-directory: apps/web
    steps:
      - uses: actions/checkout@v7
        with:
          persist-credentials: false
      - uses: actions/setup-node@v7
        with:
          node-version: 24
          cache: npm
          cache-dependency-path: apps/web/package-lock.json
      - run: npm ci
      - name: Build for Pages
        env:
          BASE_PATH: /${{ github.event.repository.name }}/
          VITE_APP_VERSION: ${{ github.sha }}
        run: npm run build
      - uses: actions/upload-pages-artifact@v5
        with:
          path: apps/web/dist

  deploy:
    needs: build
    runs-on: ubuntu-latest
    timeout-minutes: 10
    permissions:
      pages: write
      id-token: write
    environment:
      name: github-pages
      url: ${{ steps.deployment.outputs.page_url }}
    steps:
      - id: deployment
        uses: actions/deploy-pages@v4
```

### Verify

```bash
gh run watch $(gh run list --workflow pages.yml --limit 1 --json databaseId --jq '.[0].databaseId')
open "https://<you>.github.io/gha-lab/"     # shows "No API configured for this deployment."
gh api "repos/$REPO/deployments" --jq '.[0] | {environment, sha, created_at}'
```

### Discussion

- The `github-pages` environment is created automatically and records each deployment.
- `deploy-pages` uses OIDC (`id-token: write`) to prove the artifact came from this workflow.
- `BASE_PATH` is needed because project sites are served under `/<repo>/`.

---

## Example 3 — Release automation with release-please

### Goal

Version the API and web independently using Conventional Commits, produce changelogs and GitHub Releases, and **promote** the already-built image of the release commit to a version tag (no rebuild).

### Configuration

`release-please-config.json`

```json
{
  "$schema": "https://raw.githubusercontent.com/googleapis/release-please/main/schemas/config.json",
  "include-component-in-tag": true,
  "packages": {
    "services/api": { "release-type": "simple", "component": "api" },
    "apps/web": { "release-type": "node", "component": "web" }
  }
}
```

`.release-please-manifest.json`

```json
{
  "services/api": "0.1.0",
  "apps/web": "0.1.0"
}
```

Tags will look like `api-v0.2.0` and `web-v0.2.0` — that is why the `production` environment allows tags matching `*-v*` (Module 2).

### Workflow

`.github/workflows/release.yml`

```yaml
name: Release

on:
  push:
    branches: [main]

permissions: {}

concurrency:
  group: release
  cancel-in-progress: false

jobs:
  release-please:
    runs-on: ubuntu-latest
    timeout-minutes: 10
    permissions:
      contents: write
      pull-requests: write
      issues: write
    outputs:
      api-released: ${{ steps.rp.outputs['services/api--release_created'] }}
      api-version: ${{ steps.rp.outputs['services/api--version'] }}
      web-released: ${{ steps.rp.outputs['apps/web--release_created'] }}
      web-version: ${{ steps.rp.outputs['apps/web--version'] }}
    steps:
      - id: rp
        uses: googleapis/release-please-action@v4
        with:
          config-file: release-please-config.json
          manifest-file: .release-please-manifest.json

  promote-api:
    needs: release-please
    if: needs.release-please.outputs.api-released == 'true'
    runs-on: ubuntu-latest
    timeout-minutes: 30
    permissions:
      contents: read
      packages: write
    outputs:
      digest: ${{ steps.promote.outputs.digest }}
    steps:
      - uses: docker/login-action@v4
        with:
          registry: ghcr.io
          username: ${{ github.actor }}
          password: ${{ secrets.GITHUB_TOKEN }}
      - uses: docker/setup-buildx-action@v4
      - name: Wait for the commit image, then tag it with the version
        id: promote
        env:
          REPOSITORY: ${{ github.repository }}
          VERSION: ${{ needs.release-please.outputs.api-version }}
        run: |
          IMG="ghcr.io/${REPOSITORY,,}/api"
          SRC="$IMG:sha-$GITHUB_SHA"
          for i in $(seq 1 60); do
            docker buildx imagetools inspect "$SRC" >/dev/null 2>&1 && break
            echo "waiting for $SRC ($i/60)"; sleep 20
          done
          docker buildx imagetools create --tag "$IMG:$VERSION" "$SRC"
          DIGEST=$(docker buildx imagetools inspect "$IMG:$VERSION" --format '{{json .Manifest}}' | jq -r .digest)
          echo "digest=$DIGEST" >> "$GITHUB_OUTPUT"
          echo "Promoted \`$SRC\` → \`$IMG:$VERSION\` (\`$DIGEST\`)" >> "$GITHUB_STEP_SUMMARY"
```

(Example 4 adds a `deploy-production` job to this workflow.)

### The GITHUB_TOKEN trigger trap

release-please opens its release PR **using the GITHUB_TOKEN**. Events created by that token do not trigger workflows, so **CI never runs on the release PR** and the required `CI gate` check stays pending. Three fixes:

1. **Manual nudge (lab default):** close and reopen the PR yourself — your action triggers `pull_request: reopened`.
   ```bash
   PR=$(gh pr list --label "autorelease: pending" --json number --jq '.[0].number')
   gh pr close "$PR" && gh pr reopen "$PR"
   ```
2. **A fine-grained PAT** stored as secret `RELEASE_PLEASE_TOKEN` (Contents and Pull requests: read/write) and passed as `token:` to the action.
3. **A GitHub App token** (`actions/create-github-app-token`) — the production-grade option.

The same rule explains why the tags release-please pushes do **not** trigger `on: push: tags` workflows — which is why promotion happens in this workflow rather than in a separate tag-triggered one.

### Run

```bash
git switch -c ci/release
git add release-please-config.json .release-please-manifest.json .github/workflows/release.yml
git commit -m "ci: release automation"
git push -u origin HEAD && gh pr create --fill && gh pr checks --watch && gh pr merge --squash --delete-branch

# make a user-visible API change with a feat: commit
git switch main && git pull && git switch -c feat/item-count
sed -i '' 's/def list_items() -> list\[dict\]:/def list_items() -> list[dict]:\n    """Return all items."""/' services/api/app/main.py
git commit -am "feat(api): document list endpoint"
git push -u origin HEAD && gh pr create --fill && gh pr checks --watch && gh pr merge --squash --delete-branch

gh pr list --label "autorelease: pending"          # the release PR appears
# nudge CI (fix 1), wait for checks, then merge it:
gh pr merge "$PR" --squash --delete-branch
```

### Verify

```bash
gh release list                                    # api-v0.2.0
gh release view api-v0.2.0
cat services/api/version.txt                       # 0.2.0 after git pull
docker buildx imagetools inspect ghcr.io/<you>/gha-lab/api:0.2.0
```

---

## Example 4 — Container CD to AWS ECS Fargate (OIDC, staging → production)

> **AWS required:** needs a real AWS account (profile `gha-lab`). Skip it while your account isn't ready and come back later.

### Goal

- Every new API image on `main` deploys automatically to **staging**.
- Every API release deploys the **same image** to **production** after your approval.
- No AWS keys exist in GitHub: each environment assumes its own IAM role through OIDC.

### Cost and clean-up

Two ARM Fargate tasks (0.25 vCPU / 0.5 GB) with public IPv4 addresses: about **$0.03/hour** in total. Run `terraform destroy` at the end (see below).

### Infrastructure (Terraform)

`infra/aws/main.tf`

```hcl
terraform {
  required_version = ">= 1.10"
  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = "~> 6.0"
    }
  }
}

provider "aws" {
  region = var.region
  default_tags {
    tags = { project = "gha-lab", managed_by = "terraform" }
  }
}

variable "region" {
  type    = string
  default = "us-east-1"
}

variable "github_repo" {
  description = "owner/repo, lowercase"
  type        = string
}

variable "allowed_cidr" {
  description = "Your public IP in CIDR form, e.g. 203.0.113.10/32"
  type        = string
}

variable "create_oidc_provider" {
  description = "Set false if the account already has the GitHub OIDC provider (e.g. from the Terragrunt course)"
  type        = bool
  default     = true
}

locals {
  envs = ["staging", "production"]
}

data "aws_caller_identity" "current" {}

data "aws_vpc" "default" {
  default = true
}

data "aws_subnets" "default" {
  filter {
    name   = "vpc-id"
    values = [data.aws_vpc.default.id]
  }
}

# ---------- GitHub OIDC ----------
resource "aws_iam_openid_connect_provider" "github" {
  count          = var.create_oidc_provider ? 1 : 0
  url            = "https://token.actions.githubusercontent.com"
  client_id_list = ["sts.amazonaws.com"]
}

locals {
  oidc_provider_arn = var.create_oidc_provider ? aws_iam_openid_connect_provider.github[0].arn : "arn:aws:iam::${data.aws_caller_identity.current.account_id}:oidc-provider/token.actions.githubusercontent.com"
}

# ---------- Registry and cluster ----------
resource "aws_ecr_repository" "api" {
  name                 = "gha-lab/api"
  image_tag_mutability = "MUTABLE"
  force_delete         = true
}

resource "aws_ecs_cluster" "this" {
  name = "gha-lab"
}

resource "aws_cloudwatch_log_group" "api" {
  for_each          = toset(local.envs)
  name              = "/gha-lab/api-${each.key}"
  retention_in_days = 3
}

# ---------- Task execution role ----------
data "aws_iam_policy_document" "ecs_tasks_trust" {
  statement {
    actions = ["sts:AssumeRole"]
    principals {
      type        = "Service"
      identifiers = ["ecs-tasks.amazonaws.com"]
    }
  }
}

resource "aws_iam_role" "execution" {
  name               = "gha-lab-ecs-execution"
  assume_role_policy = data.aws_iam_policy_document.ecs_tasks_trust.json
}

resource "aws_iam_role_policy_attachment" "execution" {
  role       = aws_iam_role.execution.name
  policy_arn = "arn:aws:iam::aws:policy/service-role/AmazonECSTaskExecutionRolePolicy"
}

# ---------- Network ----------
resource "aws_security_group" "api" {
  name_prefix = "gha-lab-api-"
  vpc_id      = data.aws_vpc.default.id

  ingress {
    description = "API from the student's IP"
    from_port   = 8000
    to_port     = 8000
    protocol    = "tcp"
    cidr_blocks = [var.allowed_cidr]
  }

  egress {
    from_port   = 0
    to_port     = 0
    protocol    = "-1"
    cidr_blocks = ["0.0.0.0/0"]
  }
}

# ---------- Task definitions and services (CI owns the image after the first apply) ----------
resource "aws_ecs_task_definition" "api" {
  for_each                 = toset(local.envs)
  family                   = "gha-lab-api-${each.key}"
  requires_compatibilities = ["FARGATE"]
  network_mode             = "awsvpc"
  cpu                      = "256"
  memory                   = "512"
  execution_role_arn       = aws_iam_role.execution.arn

  runtime_platform {
    operating_system_family = "LINUX"
    cpu_architecture        = "ARM64"
  }

  container_definitions = jsonencode([{
    name         = "api"
    image        = "public.ecr.aws/docker/library/python:3.13-slim"
    command      = ["python", "-m", "http.server", "8000"]
    essential    = true
    portMappings = [{ containerPort = 8000, protocol = "tcp" }]
    environment  = [{ name = "APP_ENV", value = each.key }]
    logConfiguration = {
      logDriver = "awslogs"
      options = {
        awslogs-group         = aws_cloudwatch_log_group.api[each.key].name
        awslogs-region        = var.region
        awslogs-stream-prefix = "api"
      }
    }
  }])
}

resource "aws_ecs_service" "api" {
  for_each        = toset(local.envs)
  name            = "api-${each.key}"
  cluster         = aws_ecs_cluster.this.id
  task_definition = aws_ecs_task_definition.api[each.key].arn
  desired_count   = 1
  launch_type     = "FARGATE"

  network_configuration {
    subnets          = data.aws_subnets.default.ids
    security_groups  = [aws_security_group.api.id]
    assign_public_ip = true
  }

  deployment_circuit_breaker {
    enable   = true
    rollback = true
  }

  lifecycle {
    ignore_changes = [task_definition]   # GitHub Actions deploys new revisions
  }
}

# ---------- One deploy role per GitHub environment ----------
data "aws_iam_policy_document" "github_trust" {
  for_each = toset(local.envs)
  statement {
    actions = ["sts:AssumeRoleWithWebIdentity"]
    principals {
      type        = "Federated"
      identifiers = [local.oidc_provider_arn]
    }
    condition {
      test     = "StringEquals"
      variable = "token.actions.githubusercontent.com:aud"
      values   = ["sts.amazonaws.com"]
    }
    condition {
      test     = "StringEquals"
      variable = "token.actions.githubusercontent.com:sub"
      values   = ["repo:${var.github_repo}:environment:${each.key}"]
    }
  }
}

data "aws_iam_policy_document" "deploy" {
  for_each = toset(local.envs)

  statement {
    sid       = "EcrAuth"
    actions   = ["ecr:GetAuthorizationToken"]
    resources = ["*"]
  }
  statement {
    sid = "EcrPush"
    actions = [
      "ecr:BatchCheckLayerAvailability", "ecr:BatchGetImage", "ecr:CompleteLayerUpload",
      "ecr:GetDownloadUrlForLayer", "ecr:InitiateLayerUpload", "ecr:PutImage", "ecr:UploadLayerPart",
      "ecr:DescribeImages",
    ]
    resources = [aws_ecr_repository.api.arn]
  }
  statement {
    sid       = "EcsRead"
    actions   = ["ecs:DescribeTaskDefinition", "ecs:RegisterTaskDefinition", "ecs:ListTasks", "ecs:DescribeTasks", "ec2:DescribeNetworkInterfaces"]
    resources = ["*"]
  }
  statement {
    sid       = "EcsDeploy"
    actions   = ["ecs:UpdateService", "ecs:DescribeServices"]
    resources = [aws_ecs_service.api[each.key].id]
  }
  statement {
    sid       = "PassExecutionRole"
    actions   = ["iam:PassRole"]
    resources = [aws_iam_role.execution.arn]
  }
}

resource "aws_iam_role" "deploy" {
  for_each           = toset(local.envs)
  name               = "gha-lab-deploy-${each.key}"
  assume_role_policy = data.aws_iam_policy_document.github_trust[each.key].json
}

resource "aws_iam_role_policy" "deploy" {
  for_each = toset(local.envs)
  name     = "deploy"
  role     = aws_iam_role.deploy[each.key].id
  policy   = data.aws_iam_policy_document.deploy[each.key].json
}

output "deploy_role_arns" {
  value = { for env, role in aws_iam_role.deploy : env => role.arn }
}

output "ecr_repository_url" {
  value = aws_ecr_repository.api.repository_url
}
```

> Local state is fine for this lab (the state file is in `.gitignore`). In real projects use a remote backend.

```bash
export AWS_PROFILE=gha-lab
MY_IP=$(curl -s https://checkip.amazonaws.com)
terraform -chdir=infra/aws init
terraform -chdir=infra/aws apply \
  -var "github_repo=$(echo $REPO | tr '[:upper:]' '[:lower:]')" \
  -var "allowed_cidr=$MY_IP/32"
# If the account already has the GitHub OIDC provider:  -var create_oidc_provider=false

# Wire the role ARNs and ECR URL into the GitHub environments
for env in staging production; do
  gh variable set AWS_ROLE_ARN --env $env \
    --body "$(terraform -chdir=infra/aws output -json deploy_role_arns | jq -r --arg e $env '.[$e]')"
done
gh variable set ECR_REPOSITORY --body "$(terraform -chdir=infra/aws output -raw ecr_repository_url)"
gh variable set AWS_REGION --body us-east-1
```

### Reusable deploy workflow

`.github/workflows/_deploy-ecs.yml`

```yaml
name: Deploy to ECS (reusable)

on:
  workflow_call:
    inputs:
      environment:
        type: string
        required: true
      source-image:
        description: Image to deploy, by digest (ghcr.io/...@sha256:...)
        type: string
        required: true
      version:
        description: Human-readable version or tag for ECR
        type: string
        required: true

permissions: {}

jobs:
  deploy:
    name: Deploy to ${{ inputs.environment }}
    runs-on: ubuntu-latest
    timeout-minutes: 20
    environment:
      name: ${{ inputs.environment }}
      url: ${{ steps.url.outputs.url }}
    concurrency:
      group: deploy-ecs-${{ inputs.environment }}
      cancel-in-progress: false
    permissions:
      contents: read
      id-token: write
    steps:
      - uses: aws-actions/configure-aws-credentials@v6
        with:
          role-to-assume: ${{ vars.AWS_ROLE_ARN }}
          aws-region: ${{ vars.AWS_REGION }}

      - id: ecr
        uses: aws-actions/amazon-ecr-login@v2

      - uses: docker/setup-buildx-action@v4

      - name: Copy image from GHCR to ECR (no rebuild)
        id: copy
        env:
          SRC: ${{ inputs.source-image }}
          DEST: ${{ vars.ECR_REPOSITORY }}:${{ inputs.version }}
        run: |
          docker buildx imagetools create --tag "$DEST" "$SRC"
          DIGEST=$(docker buildx imagetools inspect "$DEST" --format '{{json .Manifest}}' | jq -r .digest)
          echo "image=${DEST%:*}@$DIGEST" >> "$GITHUB_OUTPUT"

      - name: Download current task definition
        env:
          ENV_NAME: ${{ inputs.environment }}
        run: |
          aws ecs describe-task-definition --task-definition "gha-lab-api-$ENV_NAME" \
            --query taskDefinition > task-definition.json

      - id: render
        uses: aws-actions/amazon-ecs-render-task-definition@v1
        with:
          task-definition: task-definition.json
          container-name: api
          image: ${{ steps.copy.outputs.image }}
          command: uvicorn app.main:app --host 0.0.0.0 --port 8000
          environment-variables: |
            APP_ENV=${{ inputs.environment }}
            APP_VERSION=${{ inputs.version }}

      - uses: aws-actions/amazon-ecs-deploy-task-definition@v2
        with:
          task-definition: ${{ steps.render.outputs.task-definition }}
          cluster: gha-lab
          service: api-${{ inputs.environment }}
          wait-for-service-stability: true

      - name: Find the public URL and smoke test
        id: url
        env:
          ENV_NAME: ${{ inputs.environment }}
        run: |
          TASK=$(aws ecs list-tasks --cluster gha-lab --service-name "api-$ENV_NAME" --desired-status RUNNING --query 'taskArns[0]' --output text)
          ENI=$(aws ecs describe-tasks --cluster gha-lab --tasks "$TASK" \
            --query "tasks[0].attachments[0].details[?name=='networkInterfaceId'].value" --output text)
          IP=$(aws ec2 describe-network-interfaces --network-interface-ids "$ENI" \
            --query 'NetworkInterfaces[0].Association.PublicIp' --output text)
          echo "url=http://$IP:8000/version" >> "$GITHUB_OUTPUT"
          echo "Deployed to $ENV_NAME: http://$IP:8000/version" >> "$GITHUB_STEP_SUMMARY"
```

> The runner is outside your `allowed_cidr`, so it cannot call the API itself; you check the URL from your laptop. (Drill 10 adds an in-AWS smoke test.)

The `command` input overrides the placeholder command from Terraform. If your version of the render action does not support `command`, remove the `command` from the Terraform task definition and drop it here (the image's `CMD` then applies).

### Staging: deploy after every API image build

Add to `.github/workflows/images.yml`:

```yaml
  deploy-staging:
    needs: api
    uses: ./.github/workflows/_deploy-ecs.yml
    permissions:
      contents: read
      id-token: write
    with:
      environment: staging
      source-image: ${{ needs.api.outputs.name }}@${{ needs.api.outputs.digest }}
      version: sha-${{ github.sha }}
```

### Production: deploy releases after approval

Add to `.github/workflows/release.yml`:

```yaml
  deploy-production:
    needs: [release-please, promote-api]
    uses: ./.github/workflows/_deploy-ecs.yml
    permissions:
      contents: read
      id-token: write
    with:
      environment: production
      source-image: ghcr.io/${{ github.repository }}/api@${{ needs.promote-api.outputs.digest }}
      version: ${{ needs.release-please.outputs.api-version }}
```

> If your login contains capital letters, replace `${{ github.repository }}` with your lowercase `<you>/gha-lab` (expressions have no lowercase function).

### Run

```bash
git switch -c cd/ecs
git add .github/workflows/_deploy-ecs.yml .github/workflows/images.yml .github/workflows/release.yml
git commit -m "ci: deploy api to ECS staging and production"
git push -u origin HEAD && gh pr create --fill && gh pr checks --watch && gh pr merge --squash --delete-branch
gh run watch $(gh run list --workflow images.yml --limit 1 --json databaseId --jq '.[0].databaseId')
```

Then ship a release (a `fix(api): …` commit → release PR → merge). The `deploy-production` job pauses with **"Waiting for review"**:

```bash
gh run list --workflow release.yml --limit 1
# Approve in the browser: run page → "Review deployments" → production → Approve and deploy
```

### Verify

```bash
for env in staging production; do
  gh api "repos/$REPO/deployments?environment=$env" --jq '.[0] | {environment, ref, created_at}'
done
curl -s "http://<staging-ip>:8000/version"      # {"version":"sha-…"}
curl -s "http://<production-ip>:8000/version"   # {"version":"0.2.1"}
aws ecs describe-services --cluster gha-lab --services api-production \
  --query 'services[0].deployments[0].{status:status,rollout:rolloutState,td:taskDefinition}'
```

Prove the trust boundary:

```bash
# A job without the production environment cannot assume the production role:
#   sub = repo:<you>/gha-lab:ref:refs/heads/main  ≠  repo:<you>/gha-lab:environment:production
```

### Clean up

```bash
terraform -chdir=infra/aws destroy -var "github_repo=$REPO" -var "allowed_cidr=$MY_IP/32"
```

---

## Example 5 — Push-based CD to k3d through ARC

### Goal

Deploy the API to the local k3d cluster from a GitHub workflow, using an **ephemeral self-hosted runner pod inside the cluster** (ARC). The cluster needs no public endpoint and CI holds no kubeconfig.

### 1. Kubernetes manifests (in `main`)

`deploy/k8s/api.yaml`

```yaml
apiVersion: v1
kind: Namespace
metadata:
  name: push-demo
---
apiVersion: apps/v1
kind: Deployment
metadata:
  name: api
  namespace: push-demo
spec:
  replicas: 1
  selector:
    matchLabels: { app: api }
  template:
    metadata:
      labels: { app: api }
    spec:
      containers:
        - name: api
          image: ghcr.io/OWNER/gha-lab/api:main
          ports: [{ containerPort: 8000 }]
          readinessProbe:
            httpGet: { path: /health, port: 8000 }
---
apiVersion: v1
kind: Service
metadata:
  name: api
  namespace: push-demo
spec:
  selector: { app: api }
  ports: [{ port: 80, targetPort: 8000 }]
---
apiVersion: networking.k8s.io/v1
kind: Ingress
metadata:
  name: api
  namespace: push-demo
spec:
  rules:
    - host: api-push.localtest.me
      http:
        paths:
          - path: /
            pathType: Prefix
            backend:
              service: { name: api, port: { number: 80 } }
```

Replace `OWNER` with your lowercase login.

### 2. RBAC for the runner pods

`deploy/k8s/arc-rbac.yaml` (applied once by you, not by CI)

```yaml
apiVersion: v1
kind: ServiceAccount
metadata:
  name: arc-deployer
  namespace: arc-runners
---
apiVersion: v1
kind: Namespace
metadata:
  name: push-demo
---
apiVersion: rbac.authorization.k8s.io/v1
kind: Role
metadata:
  name: deployer
  namespace: push-demo
rules:
  - apiGroups: ["", "apps", "networking.k8s.io"]
    resources: [deployments, services, ingresses, pods, replicasets]
    verbs: [get, list, watch, create, update, patch]
---
apiVersion: rbac.authorization.k8s.io/v1
kind: RoleBinding
metadata:
  name: arc-deployer
  namespace: push-demo
subjects:
  - kind: ServiceAccount
    name: arc-deployer
    namespace: arc-runners
roleRef:
  kind: Role
  name: deployer
  apiGroup: rbac.authorization.k8s.io
```

Because the runner may not create namespaces, remove the `Namespace` document from `api.yaml` after you apply RBAC — or keep it and accept that `kubectl apply` reports it as unchanged (it only needs `get`, which the Role does not grant cluster-wide; simplest is to delete it from `api.yaml`).

### 3. ARC with the service account

Install the controller and secret as in Module 3, B25, then install the scale set with a values file:

`deploy/k8s/arc-values.yaml`

```yaml
githubConfigUrl: https://github.com/OWNER/gha-lab
githubConfigSecret: arc-github-secret
minRunners: 0
maxRunners: 2
template:
  spec:
    serviceAccountName: arc-deployer
    containers:
      - name: runner
        image: ghcr.io/actions/actions-runner:latest
        command: ["/home/runner/run.sh"]
```

```bash
kubectl apply -f deploy/k8s/arc-rbac.yaml
helm upgrade --install k3d-runners --namespace arc-runners \
  -f deploy/k8s/arc-values.yaml \
  oci://ghcr.io/actions/actions-runner-controller-charts/gha-runner-scale-set
```

### 4. Workflow

`.github/workflows/deploy-k3d.yml`

```yaml
name: Deploy to k3d

on:
  workflow_run:
    workflows: [Images]
    types: [completed]
    branches: [main]
  workflow_dispatch:
    inputs:
      sha:
        description: Commit SHA whose image to deploy
        type: string
        required: true

permissions: {}

concurrency:
  group: deploy-k3d
  cancel-in-progress: false

jobs:
  deploy:
    if: github.event_name == 'workflow_dispatch' || github.event.workflow_run.conclusion == 'success'
    runs-on: k3d-runners
    timeout-minutes: 15
    permissions:
      contents: read
    env:
      SHA: ${{ github.event.workflow_run.head_sha || inputs.sha }}
      REPOSITORY: ${{ github.repository }}
    steps:
      - uses: actions/checkout@v7
        with:
          ref: ${{ env.SHA }}
          persist-credentials: false

      - name: Install kubectl
        run: |
          ARCH=$(uname -m); case "$ARCH" in x86_64) ARCH=amd64;; aarch64|arm64) ARCH=arm64;; esac
          VER=$(curl -fsSL https://dl.k8s.io/release/stable.txt)
          curl -fsSLo kubectl "https://dl.k8s.io/release/${VER}/bin/linux/${ARCH}/kubectl"
          chmod +x kubectl && mkdir -p "$HOME/bin" && mv kubectl "$HOME/bin/" && echo "$HOME/bin" >> "$GITHUB_PATH"

      - name: Apply manifests and roll out the commit image
        run: |
          kubectl apply -f deploy/k8s/api.yaml
          kubectl -n push-demo set image deployment/api api="ghcr.io/${REPOSITORY,,}/api:sha-${SHA}"
          kubectl -n push-demo rollout status deployment/api --timeout=120s

      - name: Summary
        run: |
          kubectl -n push-demo get deploy api -o jsonpath='{.spec.template.spec.containers[0].image}' \
            | xargs -I{} echo "Deployed \`{}\` to k3d/push-demo" >> "$GITHUB_STEP_SUMMARY"
```

### Verify

```bash
kubectl -n arc-runners get pods -w       # a runner pod appears for the job and disappears afterwards
curl -s http://api-push.localtest.me:8080/version
gh run list --workflow deploy-k3d.yml --limit 3
```

### Discussion

- `kubectl` uses the pod's **service account** automatically (in-cluster configuration) — no kubeconfig secret.
- `workflow_run` chains workflows; it runs the workflow file from the **default branch**, and `head_sha` tells you which commit the triggering run built.
- If the cluster is off, the job **queues** until a runner appears (up to 24 hours) — a real operational trait of self-hosted runners.
- **Security:** this repository is public. A malicious PR cannot reach this runner here because `deploy-k3d.yml` only runs from `workflow_run`/`workflow_dispatch` on the default branch, but any *other* workflow with `runs-on: k3d-runners` could. Drill 13 restricts the runner.

---

## Example 6 — Pull-based CD with Argo CD (GitOps)

### Goal

CI never touches the cluster. It only updates image tags in a **deploy branch**; Argo CD in k3d watches that branch and syncs the API and web apps.

### 1. Install Argo CD

```bash
kubectl create namespace argocd
kubectl apply -n argocd --server-side -f https://raw.githubusercontent.com/argoproj/argo-cd/stable/manifests/install.yaml
kubectl -n argocd rollout status deploy/argocd-server --timeout=180s
argocd admin initial-password -n argocd
kubectl -n argocd port-forward svc/argocd-server 8443:443 &   # UI at https://localhost:8443 (user admin)
```

### 2. Create the deploy branch (orphan, manifests only)

```bash
git switch --orphan deploy
git rm -rf . >/dev/null 2>&1 || true
mkdir -p gitops
```

`gitops/kustomization.yaml`

```yaml
apiVersion: kustomize.config.k8s.io/v1beta1
kind: Kustomization
namespace: gitops-demo
resources:
  - namespace.yaml
  - api.yaml
  - web.yaml
images:
  - name: api
    newName: ghcr.io/OWNER/gha-lab/api
    newTag: main
  - name: web
    newName: ghcr.io/OWNER/gha-lab/web
    newTag: main
```

`gitops/namespace.yaml`

```yaml
apiVersion: v1
kind: Namespace
metadata:
  name: gitops-demo
```

`gitops/api.yaml`

```yaml
apiVersion: apps/v1
kind: Deployment
metadata:
  name: api
spec:
  replicas: 1
  selector:
    matchLabels: { app: api }
  template:
    metadata:
      labels: { app: api }
    spec:
      containers:
        - name: api
          image: api
          ports: [{ containerPort: 8000 }]
          readinessProbe:
            httpGet: { path: /health, port: 8000 }
---
apiVersion: v1
kind: Service
metadata:
  name: api
spec:
  selector: { app: api }
  ports: [{ port: 80, targetPort: 8000 }]
---
apiVersion: networking.k8s.io/v1
kind: Ingress
metadata:
  name: api
spec:
  rules:
    - host: api.localtest.me
      http:
        paths:
          - path: /
            pathType: Prefix
            backend:
              service: { name: api, port: { number: 80 } }
```

`gitops/web.yaml`

```yaml
apiVersion: apps/v1
kind: Deployment
metadata:
  name: web
spec:
  replicas: 1
  selector:
    matchLabels: { app: web }
  template:
    metadata:
      labels: { app: web }
    spec:
      containers:
        - name: web
          image: web
          ports: [{ containerPort: 8080 }]
---
apiVersion: v1
kind: Service
metadata:
  name: web
spec:
  selector: { app: web }
  ports: [{ port: 80, targetPort: 8080 }]
---
apiVersion: networking.k8s.io/v1
kind: Ingress
metadata:
  name: web
spec:
  rules:
    - host: web.localtest.me
      http:
        paths:
          - path: /
            pathType: Prefix
            backend:
              service: { name: web, port: { number: 80 } }
```

```bash
sed -i '' "s/OWNER/<you>/" gitops/kustomization.yaml
git add gitops && git commit -m "chore: gitops manifests" && git push -u origin deploy
git switch main
```

### 3. Argo CD Application

`deploy/gitops/application.yaml` (on `main`, applied by you)

```yaml
apiVersion: argoproj.io/v1alpha1
kind: Application
metadata:
  name: gha-lab
  namespace: argocd
spec:
  project: default
  source:
    repoURL: https://github.com/OWNER/gha-lab.git
    targetRevision: deploy
    path: gitops
  destination:
    server: https://kubernetes.default.svc
    namespace: gitops-demo
  syncPolicy:
    automated:
      prune: true
      selfHeal: true
```

```bash
sed -i '' "s/OWNER/<you>/" deploy/gitops/application.yaml
kubectl apply -f deploy/gitops/application.yaml
argocd app get gha-lab --core 2>/dev/null || kubectl -n argocd get applications
```

### 4. Promotion workflow

`.github/workflows/gitops-promote.yml`

```yaml
name: GitOps promote

on:
  workflow_run:
    workflows: [Images]
    types: [completed]
    branches: [main]

permissions: {}

concurrency:
  group: gitops-promote
  cancel-in-progress: false

jobs:
  promote:
    if: github.event.workflow_run.conclusion == 'success'
    runs-on: ubuntu-latest
    timeout-minutes: 10
    permissions:
      contents: write          # push to the deploy branch
    env:
      SHA: ${{ github.event.workflow_run.head_sha }}
    steps:
      - uses: actions/checkout@v7
        with:
          ref: deploy

      - name: Update image tags
        run: |
          yq -i '(.images[] | select(.name == "api")).newTag = "sha-" + strenv(SHA)' gitops/kustomization.yaml
          yq -i '(.images[] | select(.name == "web")).newTag = "sha-" + strenv(SHA)' gitops/kustomization.yaml
          git diff

      - name: Commit and push
        run: |
          git config user.name "github-actions[bot]"
          git config user.email "41898282+github-actions[bot]@users.noreply.github.com"
          git commit -am "deploy: sha-${SHA}" || { echo "nothing to change"; exit 0; }
          git push origin HEAD:deploy
          echo "Promoted sha-${SHA} to the deploy branch" >> "$GITHUB_STEP_SUMMARY"
```

Notes:

- Here `persist-credentials` stays at its default (**true**) on purpose: the job must push. zizmor will flag it — Example 8 discusses accepting such findings consciously.
- The Images workflow builds both images on every app change, so both tags exist for each `sha-…`. (Example 7 introduces selective builds; then promote only what was built.)
- The push uses the `GITHUB_TOKEN`, so it does not trigger other workflows — no loops.

### Verify

```bash
git log origin/deploy --oneline -3
kubectl -n gitops-demo get deploy -o wide
open http://web.localtest.me:8080           # the web app lists items from api.localtest.me
kubectl -n argocd get application gha-lab -o jsonpath='{.status.sync.status} {.status.health.status}{"\n"}'
```

Try **rollback** the GitOps way:

```bash
git fetch origin deploy && git switch deploy
git revert --no-edit HEAD && git push origin deploy && git switch main
```

Argo CD syncs the previous tags within a few minutes (default polling interval about 3 minutes; click **Refresh** in the UI to hurry it).

---

## Example 7 — Custom actions and a dynamic matrix

> **AWS partly required:** The `deploy-staging` change applies only if you did Example 4; if you skipped it, leave that snippet out. Everything else runs locally.

### Goal

Replace "build every image on every change" with "build only the services that changed", using a home-made **JavaScript action** to detect changes and a **dynamic matrix** over the reusable build workflow. Add a **composite action** to remove duplicated setup in CI.

### 1. JavaScript action: `changed-services`

`.github/actions/changed-services/action.yml`

```yaml
name: Changed services
description: Map changed paths between two commits to service names (JSON list)
inputs:
  base:
    description: Base commit (empty or all-zero = treat everything as changed)
    required: false
    default: ""
  head:
    description: Head commit
    required: false
    default: HEAD
  map:
    description: JSON object of service name -> path prefix
    required: true
  always:
    description: Comma-separated path prefixes that mark every service as changed
    required: false
    default: ".github/workflows/"
outputs:
  services:
    description: JSON array of changed service names
runs:
  using: node24
  main: index.js
```

`.github/actions/changed-services/index.js`

```js
"use strict";
const { execFileSync } = require("node:child_process");
const fs = require("node:fs");

function input(name, fallback = "") {
  return (process.env[`INPUT_${name.toUpperCase()}`] ?? fallback).trim();
}

function setOutput(name, value) {
  fs.appendFileSync(process.env.GITHUB_OUTPUT, `${name}=${value}\n`);
}

try {
  const map = JSON.parse(input("map"));
  const base = input("base");
  const head = input("head", "HEAD");
  const always = input("always").split(",").map((s) => s.trim()).filter(Boolean);
  const all = Object.keys(map);

  let changed;
  if (!base || /^0+$/.test(base)) {
    console.log("No usable base commit; treating all services as changed");
    changed = all;
  } else {
    const files = execFileSync("git", ["diff", "--name-only", base, head], { encoding: "utf8" })
      .split("\n")
      .filter(Boolean);
    console.log(`Changed files:\n${files.join("\n")}`);
    if (files.some((f) => always.some((p) => f.startsWith(p)))) {
      changed = all;
    } else {
      changed = all.filter((svc) => files.some((f) => f.startsWith(map[svc])));
    }
  }

  const json = JSON.stringify(changed);
  console.log(`services=${json}`);
  setOutput("services", json);
  fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, `Changed services: \`${json}\`\n`);
} catch (err) {
  console.log(`::error::${err.message}`);
  process.exit(1);
}
```

### 2. Images workflow with a dynamic matrix

Replace the `api` and `web` jobs of `.github/workflows/images.yml` with:

```yaml
jobs:
  detect:
    runs-on: ubuntu-latest
    timeout-minutes: 5
    permissions:
      contents: read
    outputs:
      services: ${{ steps.changed.outputs.services }}
    steps:
      - uses: actions/checkout@v7
        with:
          fetch-depth: 0
          persist-credentials: false
      - id: changed
        uses: ./.github/actions/changed-services
        with:
          base: ${{ github.event.before }}
          head: ${{ github.sha }}
          map: '{"api": "services/api/", "web": "apps/web/"}'

  build:
    needs: detect
    if: needs.detect.outputs.services != '[]'
    strategy:
      fail-fast: false
      matrix:
        service: ${{ fromJSON(needs.detect.outputs.services) }}
    uses: ./.github/workflows/_build-image.yml
    permissions:
      contents: read
      packages: write
      id-token: write
      attestations: write
      artifact-metadata: write
    with:
      image: ${{ matrix.service }}
      context: ${{ matrix.service == 'api' && 'services/api' || 'apps/web' }}
      smoke-port: ${{ matrix.service == 'api' && 8000 || 0 }}
      build-args: ${{ matrix.service == 'web' && 'VITE_API_URL=http://api.localtest.me:8080' || '' }}
```

and change `deploy-staging` so it runs only when the API was built:

```yaml
  deploy-staging:
    needs: [detect, build]
    if: contains(fromJSON(needs.detect.outputs.services), 'api')
    uses: ./.github/workflows/_deploy-ecs.yml
    permissions:
      contents: read
      id-token: write
    with:
      environment: staging
      source-image: ghcr.io/<you>/gha-lab/api:sha-${{ github.sha }}
      version: sha-${{ github.sha }}
```

> Outputs of a matrixed reusable workflow are not reliable per matrix leg (the last finishing leg wins), so downstream jobs use the immutable `sha-<commit>` tag instead of the digest output. Drill 9 asks you to recover the digest properly.

### 3. Composite action for CI setup

`.github/actions/setup-api/action.yml` — as in Module 3, B15. Then in `ci.yml`, replace the `setup-python` and `pip install` steps of the `api` job with:

```yaml
      - uses: ./.github/actions/setup-api
        with:
          python-version: ${{ matrix.python }}
```

### Verify

```bash
# change only the web app
git switch -c feat/web-title && sed -i '' 's/<h1>gha-lab<\/h1>/<h1>gha-lab web<\/h1>/' apps/web/src/main.ts
git commit -am "feat(web): new title" && git push -u origin HEAD && gh pr create --fill && gh pr checks --watch
gh pr merge --squash --delete-branch
gh run view $(gh run list --workflow images.yml --limit 1 --json databaseId --jq '.[0].databaseId')
# expect: detect → ["web"], only "build (web)" ran, deploy-staging skipped
```

---

## Example 8 — Security hardening pass

### Goal

Audit and harden everything built so far.

### 1. Audit

```bash
actionlint
zizmor .github/workflows
zizmor --pedantic .github/workflows | tee /tmp/zizmor.txt
```

Typical findings and decisions:

| Finding | Decision |
|---|---|
| `unpinned-uses` (actions referenced by tag) | **Fix**: pin to SHAs / lockfile (step 3) |
| `artipacked` (persisted credentials) in `gitops-promote.yml` | **Accept** with an inline ignore comment: the job must push |
| `excessive-permissions` | **Fix**: move permissions to job level, minimal scopes |
| `template-injection` | **Fix**: pass via `env:` |
| `dangerous-triggers` (`workflow_run`) | **Review**: our `workflow_run` jobs check out only `head_sha` of `main` builds and never run PR code — accept with a comment |

Suppress a reviewed finding inline:

```yaml
      - uses: actions/checkout@v7 # zizmor: ignore[artipacked] -- job pushes to the deploy branch
        with:
          ref: deploy
```

### 2. Demonstrate and fix script injection

`.github/workflows/pr-title.yml` (deliberately vulnerable — **do not merge**)

```yaml
name: PR title (vulnerable)
on:
  pull_request:
permissions: {}
jobs:
  title:
    runs-on: ubuntu-latest
    steps:
      - run: echo "Title is ${{ github.event.pull_request.title }}"
```

Open a PR from a branch whose **title** is: `x"; echo INJECTED-$(whoami); echo "`. The log shows `INJECTED-runner`. Fixed version:

```yaml
      - env:
          TITLE: ${{ github.event.pull_request.title }}
        run: echo "Title is $TITLE"
```

zizmor reports the first version as `template-injection`. Close the PR without merging.

### 3. Pin actions and add the lockfile

```bash
gh extension install github/gh-actions-lock
gh actions-lock --help            # generate the lockfile for all workflows; note the verify command
git switch -c ci/lockfile
git add .github/workflows && git commit -m "ci: pin actions with lockfile" && git push -u origin HEAD
gh pr create --fill
```

Add a verification job to `ci.yml` (use the verify command shown by `--help`), then enable **Settings → Actions → General → Require lockfile** once every workflow is onboarded.

### 4. CODEOWNERS for workflows

`.github/CODEOWNERS`

```text
/.github/workflows/   @<you>
/.github/actions/     @<you>
/infra/               @<you>
```

and enable **Require review from Code Owners** in the ruleset when you have collaborators.

### 5. Dependabot and code scanning

Add `.github/dependabot.yml` (Module 3, B21) and `.github/workflows/security.yml` (Module 3, B22). Enable secret scanning and push protection:

```bash
gh api -X PATCH "repos/$REPO" --input - <<'EOF'
{ "security_and_analysis": {
    "secret_scanning": { "status": "enabled" },
    "secret_scanning_push_protection": { "status": "enabled" } } }
EOF
```

### 6. Workflow lint in CI

Add the `workflow-lint` job from Module 3, B19 to `ci.yml` and include it in `ci-gate`'s `needs`.

### 7. Review fork and trigger settings

- Settings → Actions → General → **Fork pull request workflows**: require approval for all outside collaborators.
- Do not use `pull_request_target`. From 2 December 2026 it is blocked by default in public repositories anyway.
- Confirm no workflow uses `secrets: inherit` toward a reusable workflow outside your control.

### Verify

```bash
zizmor --min-severity medium .github/workflows && echo "no medium+ findings"
gh api "repos/$REPO/actions/permissions/workflow" --jq .default_workflow_permissions   # read
grep -R "uses: .*@v[0-9]" .github/workflows .github/actions || echo "all uses: are SHA-pinned or locked"
```
