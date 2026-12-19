# Module 3 — How-tos

Short, task-oriented recipes. **Part A** builds the foundation CI workflow that every later example and drill extends. **Part B** is a cookbook of individual techniques. Each recipe states the goal, the YAML, and how to verify.

Prerequisite: Module 2 completed (repository `gha-lab` created, sample app committed, environments configured, actionlint and zizmor installed).

> **Workflow loop used everywhere**
> 1. Edit the workflow → `actionlint && zizmor .github/workflows`
> 2. Commit on a branch, `git push`, open a PR with `gh pr create --fill` (or push to `main` for main-only workflows)
> 3. `gh run watch` (or `gh run list`, `gh run view --log-failed`)

---

# Part A — The foundation CI workflow

## A1. Your first workflow

`.github/workflows/hello.yml`

```yaml
name: Hello
on:
  workflow_dispatch:
    inputs:
      who:
        description: Who to greet
        type: string
        default: world
permissions: {}
jobs:
  greet:
    runs-on: ubuntu-latest
    steps:
      - name: Say hello
        env:
          WHO: ${{ inputs.who }}
        run: |
          echo "Hello, $WHO!"
          echo "Runner: $RUNNER_OS / $RUNNER_ARCH"
          echo "### Hello, $WHO 👋" >> "$GITHUB_STEP_SUMMARY"
```

```bash
actionlint && zizmor .github/workflows
git add .github/workflows/hello.yml && git commit -m "ci: hello workflow" && git push
gh workflow run hello.yml -f who=Nadav
gh run watch
gh run view --web          # see the job summary
```

What you just used: an **event** with typed **inputs**, an empty **permissions** block (no token scopes at all), a **job** on a GitHub-hosted **runner**, a **run step**, the **env** pattern for inputs, and the **job summary** file.

## A2. CI for the monorepo

`.github/workflows/ci.yml`

```yaml
name: CI
on:
  pull_request:
  push:
    branches: [main]

permissions:
  contents: read

concurrency:
  group: ci-${{ github.ref }}
  cancel-in-progress: ${{ github.event_name == 'pull_request' }}

jobs:
  changes:
    name: Detect changes
    runs-on: ubuntu-latest
    permissions:
      contents: read
      pull-requests: read
    outputs:
      api: ${{ steps.filter.outputs.api }}
      web: ${{ steps.filter.outputs.web }}
    steps:
      - uses: actions/checkout@v7
        with:
          persist-credentials: false
      - uses: dorny/paths-filter@v4
        id: filter
        with:
          filters: |
            api:
              - 'services/api/**'
              - '.github/workflows/ci.yml'
            web:
              - 'apps/web/**'
              - '.github/workflows/ci.yml'

  api:
    name: API (Python ${{ matrix.python }})
    needs: changes
    if: needs.changes.outputs.api == 'true'
    runs-on: ubuntu-latest
    timeout-minutes: 10
    strategy:
      fail-fast: false
      matrix:
        python: ["3.13", "3.14"]
    defaults:
      run:
        working-directory: services/api
    steps:
      - uses: actions/checkout@v7
        with:
          persist-credentials: false
      - uses: actions/setup-python@v7
        with:
          python-version: ${{ matrix.python }}
          cache: pip
          cache-dependency-path: services/api/requirements*.txt
      - run: pip install -r requirements-dev.txt
      - name: Lint
        run: ruff check --output-format=github .
      - name: Test
        run: pytest -q --junitxml=report.xml
      - uses: actions/upload-artifact@v7
        if: always()
        with:
          name: api-test-report-py${{ matrix.python }}
          path: services/api/report.xml
          retention-days: 7

  web:
    name: Web
    needs: changes
    if: needs.changes.outputs.web == 'true'
    runs-on: ubuntu-latest
    timeout-minutes: 10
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
      - run: npm run typecheck
      - run: npm test
      - run: npm run build
      - uses: actions/upload-artifact@v7
        with:
          name: web-dist
          path: apps/web/dist
          retention-days: 7

  ci-gate:
    name: CI gate
    if: always()
    needs: [changes, api, web]
    runs-on: ubuntu-latest
    steps:
      - name: All required jobs succeeded or were skipped
        env:
          RESULTS: ${{ toJSON(needs) }}
        run: |
          echo "$RESULTS" | jq .
          echo "$RESULTS" | jq -e 'to_entries | all(.value.result == "success" or .value.result == "skipped")'
```

Why it is built this way:

- **`changes` job + `if:`** — only the parts of the monorepo that changed are tested. Changing `ci.yml` itself re-runs both.
- **Matrix** for Python versions, `fail-fast: false` so one failure does not cancel the others.
- **`persist-credentials: false`** on checkout — the token is not left in `.git/config` for later steps (zizmor flags this).
- **Caching** through the setup actions.
- **Artifacts** for test reports and the built web bundle.
- **`ci-gate`** always runs and fails if any needed job failed. It is the single **required status check** (A3), which avoids the "skipped workflow never reports" problem.
- **Concurrency** cancels outdated PR runs, but never runs on `main`.

```bash
actionlint && zizmor .github/workflows
git switch -c ci/foundation
git add .github/workflows/ci.yml && git commit -m "ci: monorepo CI" && git push -u origin HEAD
gh pr create --fill
gh pr checks --watch
```

## A3. Make CI a merge requirement (ruleset)

```bash
OWNER=$(gh api user --jq .login); REPO="$OWNER/gha-lab"
gh api -X POST "repos/$REPO/rulesets" --input - <<'EOF'
{
  "name": "main protection",
  "target": "branch",
  "enforcement": "active",
  "conditions": { "ref_name": { "include": ["~DEFAULT_BRANCH"], "exclude": [] } },
  "rules": [
    { "type": "deletion" },
    { "type": "non_fast_forward" },
    { "type": "pull_request", "parameters": {
        "required_approving_review_count": 0,
        "dismiss_stale_reviews_on_push": true,
        "require_code_owner_review": false,
        "require_last_push_approval": false,
        "required_review_thread_resolution": false } },
    { "type": "required_status_checks", "parameters": {
        "strict_required_status_checks_policy": false,
        "required_status_checks": [ { "context": "CI gate" } ] } }
  ]
}
EOF
```

From now on every change to `main` goes through a PR that must pass **CI gate**. Merge the A2 PR: `gh pr merge --squash --delete-branch`.

> `required_approving_review_count: 0` because you work alone. Real teams require at least one approval.

---

# Part B — Cookbook

## B1. Triggers and filters

```yaml
on:
  push:
    branches: [main, "release/**"]
    tags: ["v*", "*-v*"]
    paths-ignore: ["**/*.md", "docs/**"]
  pull_request:
    types: [opened, synchronize, reopened, ready_for_review]
    paths: ["services/api/**"]
  schedule:
    - cron: "30 3 * * 1-5"
      timezone: "Asia/Jerusalem"     # since March 2026; default is UTC
  workflow_dispatch:
    inputs:
      environment:
        type: choice
        options: [staging, production]
        default: staging
      dry-run:
        type: boolean
        default: true
```

- `paths` and `paths-ignore` cannot both be used for the same event.
- Draft PRs still trigger `pull_request`; skip them with `if: github.event.pull_request.draft == false`.
- Scheduled workflows run on the default branch only.

## B2. Contexts, expressions and conditions

```yaml
jobs:
  info:
    runs-on: ubuntu-latest
    steps:
      - name: Dump contexts (debugging only)
        env:
          GITHUB_CONTEXT: ${{ toJSON(github) }}
        run: echo "$GITHUB_CONTEXT" | jq '{event_name, ref, sha, actor, repository}'

      - name: Only on main
        if: github.ref == 'refs/heads/main'
        run: echo "main branch"

      - name: Choose a size with case()
        env:
          SIZE: ${{ case(github.event_name == 'schedule', 'large', github.event_name == 'push', 'medium', 'small') }}
        run: echo "size=$SIZE"

      - name: Runs even if earlier steps failed
        if: always()
        run: echo "cleanup"

      - name: Only when something failed
        if: failure()
        run: echo "::error::Something failed earlier"
```

> `case()` (January 2026) takes condition/value pairs and a final default. If your actionlint version does not know it yet, use the classic `cond && 'a' || 'b'` pattern.

## B3. Step outputs and job outputs

```yaml
jobs:
  version:
    runs-on: ubuntu-latest
    outputs:
      tag: ${{ steps.meta.outputs.tag }}
    steps:
      - id: meta
        run: echo "tag=sha-${GITHUB_SHA::7}" >> "$GITHUB_OUTPUT"
  use:
    needs: version
    runs-on: ubuntu-latest
    steps:
      - env:
          TAG: ${{ needs.version.outputs.tag }}
        run: echo "Image tag will be $TAG"
```

Multiline output:

```bash
{
  echo "notes<<EOF"
  git log -5 --oneline
  echo "EOF"
} >> "$GITHUB_OUTPUT"
```

## B4. Artifacts between jobs

```yaml
  build:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v7
        with: { persist-credentials: false }
      - run: mkdir -p out && date > out/build.txt
      - uses: actions/upload-artifact@v7
        with:
          name: build-out
          path: out/
  publish:
    needs: build
    runs-on: ubuntu-latest
    steps:
      - uses: actions/download-artifact@v8
        with:
          name: build-out
          path: out/
      - run: cat out/build.txt
```

Download artifacts after a run: `gh run download <run-id> -n build-out`.

## B5. Caching

Built-in (preferred):

```yaml
- uses: actions/setup-node@v7
  with:
    node-version: 24
    cache: npm
    cache-dependency-path: apps/web/package-lock.json
```

Explicit cache:

```yaml
- uses: actions/cache@v6
  with:
    path: ~/.cache/pre-commit
    key: precommit-${{ runner.os }}-${{ hashFiles('.pre-commit-config.yaml') }}
    restore-keys: |
      precommit-${{ runner.os }}-
```

Inspect and clear: `gh cache list`, `gh cache delete <key>`.

## B6. Matrix — static and dynamic

Static with include/exclude:

```yaml
strategy:
  fail-fast: false
  max-parallel: 3
  matrix:
    os: [ubuntu-latest, ubuntu-24.04-arm]
    python: ["3.13", "3.14"]
    exclude:
      - os: ubuntu-24.04-arm
        python: "3.13"
runs-on: ${{ matrix.os }}
```

Dynamic (from a previous job):

```yaml
jobs:
  plan:
    runs-on: ubuntu-latest
    outputs:
      services: ${{ steps.list.outputs.services }}
    steps:
      - id: list
        run: echo 'services=["api","web"]' >> "$GITHUB_OUTPUT"
  build:
    needs: plan
    if: needs.plan.outputs.services != '[]'
    strategy:
      matrix:
        service: ${{ fromJSON(needs.plan.outputs.services) }}
    runs-on: ubuntu-latest
    steps:
      - env:
          SERVICE: ${{ matrix.service }}
        run: echo "building $SERVICE"
```

## B7. Concurrency for deployments

```yaml
jobs:
  deploy:
    concurrency:
      group: deploy-${{ inputs.environment }}
      cancel-in-progress: false      # queue, never interrupt a deployment
```

## B8. Parallel steps inside one job

```yaml
steps:
  - uses: actions/checkout@v7
    with: { persist-credentials: false }
  - name: Start the API
    id: api
    working-directory: services/api
    run: pip install -r requirements.txt && uvicorn app.main:app --port 8000
    background: true
  - name: Wait until healthy
    run: |
      for i in $(seq 1 30); do curl -fs localhost:8000/health && exit 0; sleep 1; done; exit 1
  - name: Smoke test
    run: curl -fs localhost:8000/items | jq length
  - name: Stop the API
    cancel: api
  - parallel:
      - run: echo "lint docs"
      - run: echo "check links"
```

`background: true` means *started*, not *ready* — always add a readiness check. Max 10 background steps per job; all share the runner's CPU and memory. If your actionlint version does not recognize these keys yet, update it.

## B9. Environments, variables and secrets

```bash
gh variable set API_PORT --body 8000                                   # repository variable
gh variable set DESIRED_COUNT --env production --body 1                # environment variable
gh secret set NOTIFY_WEBHOOK --env production --body "https://example.invalid/hook"
gh secret list --env production
```

```yaml
jobs:
  deploy:
    runs-on: ubuntu-latest
    environment:
      name: production
      url: https://example.com
    steps:
      - env:
          COUNT: ${{ vars.DESIRED_COUNT }}
          HOOK: ${{ secrets.NOTIFY_WEBHOOK }}
        run: echo "deploying $COUNT tasks (hook is masked: $HOOK)"
```

The job waits for your approval in the run page (or `gh run view` → "Review deployments" in the UI).

## B10. GITHUB_TOKEN permissions

```yaml
permissions: {}            # workflow default: nothing

jobs:
  test:
    permissions:
      contents: read
  publish:
    permissions:
      contents: read
      packages: write      # GHCR push
      id-token: write      # OIDC / attestations
      attestations: write
```

Check what a job actually got: the "Set up job" log section lists the **GITHUB_TOKEN Permissions**.

## B11. Authenticate to AWS with OIDC

> **AWS required:** needs a real AWS account (profile `gha-lab`). Skip it while your account isn't ready and come back later.

AWS side (Terraform in Example 4): an IAM OIDC provider for `https://token.actions.githubusercontent.com` and a role whose trust policy restricts `token.actions.githubusercontent.com:sub`.

Workflow side:

```yaml
permissions:
  contents: read
  id-token: write
jobs:
  whoami:
    runs-on: ubuntu-latest
    environment: staging
    steps:
      - uses: aws-actions/configure-aws-credentials@v6
        with:
          role-to-assume: ${{ vars.AWS_ROLE_ARN }}
          aws-region: us-east-1
      - run: aws sts get-caller-identity
```

To inspect the claims GitHub puts in the token (debugging):

```yaml
      - name: Show OIDC claims (no secrets printed)
        run: |
          TOKEN=$(curl -sH "Authorization: bearer $ACTIONS_ID_TOKEN_REQUEST_TOKEN" \
            "$ACTIONS_ID_TOKEN_REQUEST_URL&audience=sts.amazonaws.com" | jq -r .value)
          echo "$TOKEN" | cut -d. -f2 | base64 -d 2>/dev/null | jq '{sub, aud, ref, environment, job_workflow_ref}'
```

## B12. Build and push a container image to GHCR

```yaml
permissions:
  contents: read
  packages: write
jobs:
  image:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v7
        with: { persist-credentials: false }
      - uses: docker/setup-buildx-action@v4
      - uses: docker/login-action@v4
        with:
          registry: ghcr.io
          username: ${{ github.actor }}
          password: ${{ secrets.GITHUB_TOKEN }}
      - id: meta
        uses: docker/metadata-action@v6
        with:
          images: ghcr.io/${{ github.repository }}/api
          tags: |
            type=sha,format=long
            type=ref,event=branch
      - id: push
        uses: docker/build-push-action@v7
        with:
          context: services/api
          push: ${{ github.event_name != 'pull_request' }}
          tags: ${{ steps.meta.outputs.tags }}
          labels: ${{ steps.meta.outputs.labels }}
          cache-from: type=gha,scope=api
          cache-to: type=gha,scope=api,mode=max
          build-args: |
            GIT_SHA=${{ github.sha }}
      - run: echo "digest=${{ steps.push.outputs.digest }}" >> "$GITHUB_STEP_SUMMARY"
```

- `github.repository` must be **lowercase** for image names; if your user name has capitals, lowercase it in a step first.
- Multi-architecture: add `docker/setup-qemu-action@v4` and `platforms: linux/amd64,linux/arm64` (slower), or build each architecture natively on `ubuntu-latest` and `ubuntu-24.04-arm` and merge manifests.
- After the first push, set the package to **public** (Package settings → Change visibility) so k3d can pull it without credentials.

## B13. Artifact attestations (provenance and SBOM)

```yaml
permissions:
  contents: read
  packages: write
  id-token: write
  attestations: write
  artifact-metadata: write
steps:
  # … build-push step with id: push and sbom: true …
  - uses: actions/attest@v4
    with:
      subject-name: ghcr.io/${{ github.repository }}/api
      subject-digest: ${{ steps.push.outputs.digest }}
      push-to-registry: true
```

Verify:

```bash
gh attestation verify oci://ghcr.io/<you>/gha-lab/api@sha256:<digest> --owner <you>
```

## B14. Reusable workflow

`.github/workflows/_hello-reusable.yml`

```yaml
name: Reusable hello
on:
  workflow_call:
    inputs:
      who:
        type: string
        required: true
    outputs:
      greeting:
        value: ${{ jobs.greet.outputs.greeting }}
permissions: {}
jobs:
  greet:
    runs-on: ubuntu-latest
    outputs:
      greeting: ${{ steps.g.outputs.greeting }}
    steps:
      - id: g
        env:
          WHO: ${{ inputs.who }}
        run: echo "greeting=Hello $WHO" >> "$GITHUB_OUTPUT"
```

Caller:

```yaml
jobs:
  call:
    uses: ./.github/workflows/_hello-reusable.yml
    with:
      who: team
  show:
    needs: call
    runs-on: ubuntu-latest
    steps:
      - env:
          G: ${{ needs.call.outputs.greeting }}
        run: echo "$G"
```

The leading underscore is a naming convention for "not triggered directly".

## B15. Composite action

`.github/actions/setup-api/action.yml`

```yaml
name: Setup API
description: Install Python and the API's dev dependencies with caching
inputs:
  python-version:
    description: Python version
    default: "3.13"
runs:
  using: composite
  steps:
    - uses: actions/setup-python@v7
      with:
        python-version: ${{ inputs.python-version }}
        cache: pip
        cache-dependency-path: services/api/requirements*.txt
    - shell: bash
      working-directory: services/api
      run: pip install -r requirements-dev.txt
```

Use (after checkout — local actions need the repository on disk):

```yaml
- uses: actions/checkout@v7
  with: { persist-credentials: false }
- uses: ./.github/actions/setup-api
  with:
    python-version: ${{ matrix.python }}
```

`run` steps in composite actions must declare `shell:`.

## B16. JavaScript action (no dependencies)

Full example in Module 4, Example 7. Skeleton:

`.github/actions/hello-js/action.yml`

```yaml
name: Hello JS
description: Minimal JavaScript action
inputs:
  who:
    description: Name
    default: world
outputs:
  message:
    description: The greeting
runs:
  using: node24
  main: index.js
```

`.github/actions/hello-js/index.js`

```js
const fs = require("node:fs");
const who = process.env["INPUT_WHO"] || "world";       // inputs arrive as INPUT_<NAME>
const message = `Hello ${who} from Node ${process.version}`;
fs.appendFileSync(process.env.GITHUB_OUTPUT, `message=${message}\n`);
console.log(message);
```

For anything non-trivial, use `@actions/core` and bundle with `@vercel/ncc` or `esbuild` so `node_modules` is not committed.

## B17. Annotations, groups and summaries

```bash
echo "::group::Install"
pip install -r requirements.txt
echo "::endgroup::"
echo "::warning file=services/api/app/main.py,line=1::Example warning"
echo "::notice::Deployed version 1.2.3"
echo "::add-mask::$SOME_DERIVED_SECRET"
{
  echo "## Deployment"
  echo "| Env | Version |"
  echo "|---|---|"
  echo "| staging | 1.2.3 |"
} >> "$GITHUB_STEP_SUMMARY"
```

## B18. Debugging a run

```bash
gh run list --workflow ci.yml --limit 5
gh run view <run-id> --log-failed
gh run rerun <run-id> --failed --debug          # re-run failed jobs with debug logging
gh variable set ACTIONS_STEP_DEBUG --body true  # permanent step debug (remove afterwards!)
```

Skipped jobs show the evaluated `if:` expression in their log — check it when a job "mysteriously" did not run.

## B19. Lint and audit workflows

```bash
actionlint
zizmor .github/workflows
zizmor --pedantic .github/workflows
```

In CI (Example 8 adds this job):

```yaml
  workflow-lint:
    runs-on: ubuntu-latest
    permissions:
      contents: read
    steps:
      - uses: actions/checkout@v7
        with: { persist-credentials: false }
      - name: actionlint
        run: |
          bash <(curl -sSfL https://raw.githubusercontent.com/rhysd/actionlint/main/scripts/download-actionlint.bash)
          ./actionlint -color
      - name: zizmor
        run: pipx run zizmor --format=github .github/workflows
```

## B20. Pin actions to SHAs and use the lockfile

Manual SHA pin:

```bash
gh api repos/actions/checkout/git/ref/tags/v7.0.1 --jq .object.sha
# then:  uses: actions/checkout@<sha> # v7.0.1
```

Lockfile (GA October 2026):

```bash
gh extension install github/gh-actions-lock
gh actions-lock --help          # follow the help: generate/update, and verify mode for CI
git add .github/workflows/actions.lock && git commit -m "ci: add actions lockfile"
```

Then enable the **Require lockfile** policy in repository settings (Actions → General) once all workflows are onboarded. Dependabot updates lockfile entries together with version bumps.

## B21. Dependabot for actions, pip, npm and Docker

`.github/dependabot.yml`

```yaml
version: 2
updates:
  - package-ecosystem: github-actions
    directory: /
    schedule:
      interval: weekly
    groups:
      actions:
        patterns: ["*"]
  - package-ecosystem: pip
    directory: /services/api
    schedule:
      interval: weekly
  - package-ecosystem: npm
    directory: /apps/web
    schedule:
      interval: weekly
  - package-ecosystem: docker
    directories: ["/services/api", "/apps/web"]
    schedule:
      interval: weekly
```

## B22. Code scanning and dependency review

```yaml
name: Security
on:
  pull_request:
  push:
    branches: [main]
  schedule:
    - cron: "0 4 * * 1"
permissions:
  contents: read
jobs:
  codeql:
    runs-on: ubuntu-latest
    permissions:
      contents: read
      security-events: write
    strategy:
      fail-fast: false
      matrix:
        language: [python, javascript-typescript, actions]
    steps:
      - uses: actions/checkout@v7
        with: { persist-credentials: false }
      - uses: github/codeql-action/init@v4
        with:
          languages: ${{ matrix.language }}
      - uses: github/codeql-action/analyze@v4
  dependency-review:
    if: github.event_name == 'pull_request'
    runs-on: ubuntu-latest
    permissions:
      contents: read
    steps:
      - uses: actions/dependency-review-action@v4
        with:
          fail-on-severity: high
```

The `actions` language makes CodeQL analyze your workflow files themselves.

## B23. Deploy a static site to GitHub Pages

Enable Pages with source "GitHub Actions":

```bash
gh api -X POST "repos/$REPO/pages" -f build_type=workflow
```

```yaml
jobs:
  build:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v7
        with: { persist-credentials: false }
      - uses: actions/setup-node@v7
        with: { node-version: 24, cache: npm, cache-dependency-path: apps/web/package-lock.json }
      - working-directory: apps/web
        env:
          BASE_PATH: /${{ github.event.repository.name }}/
        run: npm ci && npm run build
      - uses: actions/upload-pages-artifact@v5
        with:
          path: apps/web/dist
  deploy:
    needs: build
    runs-on: ubuntu-latest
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

## B24. Self-hosted runner on your Mac (quick look)

Use a **throwaway** registration only to understand the mechanics; ARC (B25) is the recommended way.

```bash
# Settings → Actions → Runners → New self-hosted runner (macOS, ARM64) shows the exact commands, e.g.:
mkdir ~/actions-runner && cd ~/actions-runner
# curl -o actions-runner-osx-arm64-<ver>.tar.gz -L https://github.com/actions/runner/releases/download/v<ver>/actions-runner-osx-arm64-<ver>.tar.gz
# tar xzf ./actions-runner-osx-arm64-<ver>.tar.gz
# ./config.sh --url https://github.com/<you>/gha-lab --token <TOKEN> --labels mac-lab --ephemeral
./run.sh
```

```yaml
runs-on: [self-hosted, macOS, mac-lab]
```

`--ephemeral` makes the runner take one job and unregister. Remove it afterwards: `./config.sh remove --token <TOKEN>`.

## B25. Actions Runner Controller on k3d

1. Create a **fine-grained personal access token** for the `gha-lab` repository with **Administration: Read and write** (repository-level runners). Store it in your shell as `ARC_PAT` (do not commit it).
2. Install the controller and a scale set:

```bash
helm install arc \
  --namespace arc-systems --create-namespace \
  oci://ghcr.io/actions/actions-runner-controller-charts/gha-runner-scale-set-controller

kubectl create namespace arc-runners
kubectl -n arc-runners create secret generic arc-github-secret --from-literal=github_token="$ARC_PAT"

helm install k3d-runners \
  --namespace arc-runners \
  --set githubConfigUrl="https://github.com/<you>/gha-lab" \
  --set githubConfigSecret=arc-github-secret \
  --set minRunners=0 --set maxRunners=2 \
  oci://ghcr.io/actions/actions-runner-controller-charts/gha-runner-scale-set

kubectl -n arc-systems get pods
kubectl -n arc-runners get pods -w      # pods appear only while jobs run
```

3. Target it:

```yaml
runs-on: k3d-runners
```

For production use a **GitHub App** instead of a PAT. Example 5 adds a service account so runner pods can deploy into the cluster.

## B26. Release automation with release-please

Covered end-to-end in Module 4, Example 3. Minimal single-package form:

```yaml
on:
  push:
    branches: [main]
permissions:
  contents: write
  pull-requests: write
  issues: write
jobs:
  release-please:
    runs-on: ubuntu-latest
    steps:
      - uses: googleapis/release-please-action@v4
        with:
          release-type: simple
```

## B27. Clean up

> **AWS partly required:** Only `terraform -chdir=infra/aws destroy` needs AWS, and only if you did Example 4. Everything else runs locally.

```bash
gh run list --limit 100 --json databaseId --jq '.[].databaseId' | xargs -n1 gh run delete   # optional: tidy history
gh cache delete --all
helm -n arc-runners uninstall k3d-runners; helm -n arc-systems uninstall arc
terraform -chdir=infra/aws destroy                                                          # after Example 4
```
