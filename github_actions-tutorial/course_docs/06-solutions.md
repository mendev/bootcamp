# Module 6 — Model Solutions

These are *model* answers, not the only correct ones. Compare the ideas, not the exact YAML. Snippets show only what changes; `…` means "unchanged".

---

## Drill 1 — Docs job for Markdown changes

In `ci.yml`, add a `docs` filter and job, and add `docs` to the gate's `needs`:

```yaml
jobs:
  changes:
    # …
    outputs:
      api: ${{ steps.filter.outputs.api }}
      web: ${{ steps.filter.outputs.web }}
      docs: ${{ steps.filter.outputs.docs }}
    steps:
      # …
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
            docs:
              - '**/*.md'

  docs:
    name: Docs
    needs: changes
    if: needs.changes.outputs.docs == 'true'
    runs-on: ubuntu-latest
    timeout-minutes: 5
    steps:
      - uses: actions/checkout@v7
        with:
          persist-credentials: false
      - uses: actions/setup-node@v7
        with:
          node-version: 24
      - run: npx --yes markdownlint-cli2 "**/*.md" "#**/node_modules"

  ci-gate:
    name: CI gate
    if: always()
    needs: [changes, api, web, docs]
    # …
```

Note: `services/api/**` also matches `services/api/README.md`, so a README inside a service runs both `docs` and `api` — acceptable.

**Why not `paths-ignore`?** If the whole workflow is skipped, the `CI gate` check is never reported, and a required check that never reports stays "Expected — waiting" forever, so the PR cannot merge.

---

## Drill 2 — Experimental matrix leg

```yaml
  api:
    name: API (Python ${{ matrix.python }})
    # …
    # fail-fast: false → a failing leg does not cancel the other legs.
    # continue-on-error on the experimental leg → its failure does not fail the job/workflow.
    continue-on-error: ${{ matrix.experimental }}
    strategy:
      fail-fast: false
      matrix:
        python: ["3.13", "3.14"]
        experimental: [false]
        include:
          - python: "3.12"
            experimental: true
    steps:
      # …
      - name: Simulated failure (remove after the test)
        if: matrix.python == '3.12'
        run: exit 1
```

Result: the 3.12 leg shows a red ✗ with an error annotation, the `api` job result is `success`, and the gate passes. Remove the simulated failure afterwards.

---

## Drill 3 — Test summary from JUnit XML

Add after the `Test` step of the `api` job:

```yaml
      - name: Test summary
        if: ${{ !cancelled() }}        # run after failed tests, but not on cancellation
        env:
          PY: ${{ matrix.python }}
        run: |
          python - <<'PY'
          import os, xml.etree.ElementTree as ET
          root = ET.parse("report.xml").getroot()
          suite = root if root.tag == "testsuite" else root.find("testsuite")
          tests = int(suite.get("tests", 0)); failed = int(suite.get("failures", 0)) + int(suite.get("errors", 0))
          skipped = int(suite.get("skipped", 0)); passed = tests - failed - skipped
          rows = [f"| {os.environ['PY']} | {passed} | {failed} | {skipped} | {float(suite.get('time', 0)):.2f}s |"]
          with open(os.environ["GITHUB_STEP_SUMMARY"], "a") as f:
              f.write("| Python | Passed | Failed | Skipped | Duration |\n|---|---|---|---|---|\n")
              f.write("\n".join(rows) + "\n")
              for case in suite.iter("testcase"):
                  if case.find("failure") is not None or case.find("error") is not None:
                      f.write(f"- ❌ `{case.get('classname')}.{case.get('name')}`\n")
          PY
```

- `!cancelled()` vs `always()`: both run after a failed step; `!cancelled()` skips the summary when someone cancels the run, which is what you want (there is no complete report).
- Test names come from the XML file inside Python — they are never inserted into the script via `${{ }}`, so a malicious test name cannot inject shell code.

---

## Drill 4 — Nightly with timezone and manual override

`.github/workflows/nightly.yml`

```yaml
name: Nightly
run-name: ${{ github.event_name == 'schedule' && 'nightly' || format('manual ({0})', inputs.python) }}

on:
  schedule:
    - cron: "30 2 * * 0-4"        # Sun–Thu = the Israeli work week; use 1-5 for Mon–Fri
      timezone: "Asia/Jerusalem"
  workflow_dispatch:
    inputs:
      python:
        type: choice
        options: ["3.13", "3.14"]
        default: "3.13"

permissions:
  contents: read

jobs:
  api:
    runs-on: ubuntu-latest
    timeout-minutes: 15
    strategy:
      fail-fast: false
      matrix:
        python: ${{ github.event_name == 'workflow_dispatch' && fromJSON(format('["{0}"]', inputs.python)) || fromJSON('["3.13","3.14"]') }}
    defaults:
      run:
        working-directory: services/api
    steps:
      - uses: actions/checkout@v7
        with:
          persist-credentials: false
      - uses: ./.github/actions/setup-api
        with:
          python-version: ${{ matrix.python }}
      - run: pytest -q
```

Notes: scheduled workflows run only from the default branch; GitHub may delay scheduled runs at busy times, and disables schedules in public repositories after 60 days without repository activity. `case()` is an alternative to the `&& ||` pattern for `run-name`.

---

## Drill 5 — Multi-arch images, PR builds without push

Two inputs added to `_build-image.yml`:

```yaml
      platforms:
        type: string
        default: linux/amd64,linux/arm64
```

and in the build steps:

```yaml
      - uses: docker/setup-qemu-action@v4
      - uses: docker/setup-buildx-action@v4
      # …
      - id: push
        uses: docker/build-push-action@v7
        with:
          platforms: ${{ inputs.platforms }}
          # … everything else unchanged
```

The smoke test still works: `docker run` pulls the runner's native platform from the multi-arch index.

**PR builds** cannot reuse `_build-image.yml`: its job requests `packages: write`, `id-token: write`, etc., and a called workflow fails if it asks for more than the caller grants. So add a separate, unprivileged job to `images.yml`:

```yaml
on:
  pull_request:
    paths: ["services/api/**", "apps/web/**", ".github/workflows/images.yml"]
  push:
    # … unchanged

jobs:
  pr-build:
    if: github.event_name == 'pull_request'
    runs-on: ubuntu-latest
    timeout-minutes: 20
    permissions:
      contents: read
    strategy:
      matrix:
        include:
          - { image: api, context: services/api }
          - { image: web, context: apps/web }
    steps:
      - uses: actions/checkout@v7
        with:
          persist-credentials: false
      - uses: docker/setup-buildx-action@v4
      - uses: docker/build-push-action@v7
        with:
          context: ${{ matrix.context }}
          platforms: linux/amd64
          push: false
          cache-from: type=gha,scope=${{ matrix.image }}
          cache-to: type=gha,scope=${{ matrix.image }}-pr,mode=max

  detect:      # and every job that pushes or deploys:
    if: github.event_name != 'pull_request'
    # …
```

The `gha` cache needs no special permission (it uses the runner's cache token). Writing PR cache to a separate scope keeps untrusted PR layers out of the `main` cache that production builds read.

Verify:

```bash
docker buildx imagetools inspect ghcr.io/<you>/gha-lab/api:main | grep Platform
```

---

## Drill 6 — Verify provenance before deploying

> **AWS required:** needs a real AWS account (profile `gha-lab`). Skip it while your account isn't ready and come back later.

In `_deploy-ecs.yml`, before "Copy image":

```yaml
      - name: Verify build provenance
        env:
          GH_TOKEN: ${{ github.token }}
          SRC: ${{ inputs.source-image }}
          REPOSITORY: ${{ github.repository }}
        run: |
          gh attestation verify "oci://$SRC" \
            --repo "$REPOSITORY" \
            --signer-workflow "$REPOSITORY/.github/workflows/_build-image.yml"
```

Permissions of the deploy job (and of the calling jobs in `images.yml`, `release.yml`):

```yaml
    permissions:
      contents: read
      id-token: write          # OIDC to AWS
      attestations: read       # read attestations through the API
```

Test the negative case:

```bash
docker buildx build --platform linux/amd64 -t ghcr.io/<you>/gha-lab/api:handmade --push services/api
DIGEST=$(docker buildx imagetools inspect ghcr.io/<you>/gha-lab/api:handmade --format '{{json .Manifest}}' | jq -r .digest)
gh workflow run rollback-ecs.yml -f environment=staging -f version=handmade   # from Drill 8 — fails at "Verify build provenance"
```

`--signer-workflow` matters: without it, any workflow in the repository (including a compromised PR workflow on a branch) could produce an acceptable attestation.

---

## Drill 7 — Release notes with the digest

Add the tag output to the `release-please` job:

```yaml
      api-tag: ${{ steps.rp.outputs['services/api--tag_name'] }}
```

New job in `release.yml`:

```yaml
  annotate-release:
    needs: [release-please, promote-api]
    runs-on: ubuntu-latest
    timeout-minutes: 5
    permissions:
      contents: write
    env:
      GH_TOKEN: ${{ github.token }}
      TAG: ${{ needs.release-please.outputs.api-tag }}
      DIGEST: ${{ needs.promote-api.outputs.digest }}
      REPOSITORY: ${{ github.repository }}
    steps:
      - run: |
          IMG="ghcr.io/${REPOSITORY,,}/api@${DIGEST}"
          gh release view "$TAG" --repo "$REPOSITORY" --json body --jq .body > notes.md
          cat >> notes.md <<EOF

          ## Container image
          \`$IMG\`

          Verify:
          \`\`\`bash
          gh attestation verify oci://$IMG --repo $REPOSITORY
          \`\`\`
          EOF
          gh release edit "$TAG" --repo "$REPOSITORY" --notes-file notes.md
```

No checkout is needed (`--repo` tells `gh` which repository). The release already exists because `release-please` finished before this job (via `needs`).

---

## Drill 8 — Manual ECS rollback

> **AWS required:** needs a real AWS account (profile `gha-lab`). Skip it while your account isn't ready and come back later.

`.github/workflows/rollback-ecs.yml`

```yaml
name: Rollback ECS
run-name: Rollback ${{ inputs.environment }} to ${{ inputs.version }}

on:
  workflow_dispatch:
    inputs:
      environment:
        type: choice
        options: [staging, production]
      version:
        description: Image tag in GHCR (e.g. 0.2.0 or sha-<commit>)
        type: string
        required: true

permissions: {}

jobs:
  resolve:
    runs-on: ubuntu-latest
    timeout-minutes: 5
    permissions:
      contents: read
    outputs:
      image: ${{ steps.r.outputs.image }}
    steps:
      - uses: docker/setup-buildx-action@v4
      - id: r
        env:
          REPOSITORY: ${{ github.repository }}
          VERSION: ${{ inputs.version }}
        run: |
          [[ "$VERSION" =~ ^[A-Za-z0-9._-]+$ ]] || { echo "::error::invalid version '$VERSION'"; exit 1; }
          IMG="ghcr.io/${REPOSITORY,,}/api"
          if ! DIGEST=$(docker buildx imagetools inspect "$IMG:$VERSION" --format '{{json .Manifest}}' 2>/dev/null | jq -r .digest); then
            echo "::error::tag $IMG:$VERSION does not exist"; exit 1
          fi
          echo "image=$IMG@$DIGEST" >> "$GITHUB_OUTPUT"

  deploy:
    needs: resolve
    uses: ./.github/workflows/_deploy-ecs.yml
    permissions:
      contents: read
      id-token: write
      attestations: read
    with:
      environment: ${{ inputs.environment }}
      source-image: ${{ needs.resolve.outputs.image }}
      version: ${{ inputs.version }}
```

Production approval still applies because the reusable job declares `environment: production`; protection rules belong to the environment, not to the workflow. Run it from `main` (the production environment's branch policy allows only `main` and release tags).

```bash
gh workflow run rollback-ecs.yml -f environment=production -f version=0.2.0
```

---

## Drill 9 — Per-leg digests from a matrix of reusable workflows

> **AWS partly required:** Only the final `deploy-staging` run needs ECS from Example 4. Everything else runs locally.

At the end of `_build-image.yml`:

```yaml
      - name: Record digest
        env:
          DIGEST: ${{ steps.push.outputs.digest }}
        run: echo "$DIGEST" > digest.txt
      - uses: actions/upload-artifact@v7
        with:
          name: digest-${{ inputs.image }}
          path: digest.txt
          retention-days: 1
```

In `images.yml`:

```yaml
  resolve-api:
    needs: [detect, build]
    if: contains(fromJSON(needs.detect.outputs.services), 'api')
    runs-on: ubuntu-latest
    timeout-minutes: 5
    permissions: {}
    outputs:
      image: ${{ steps.r.outputs.image }}
    steps:
      - uses: actions/download-artifact@v8
        with:
          name: digest-api
      - id: r
        env:
          REPOSITORY: ${{ github.repository }}
        run: |
          DIGEST=$(cat digest.txt)
          [[ "$DIGEST" =~ ^sha256:[0-9a-f]{64}$ ]] || { echo "::error::bad digest"; exit 1; }
          echo "image=ghcr.io/${REPOSITORY,,}/api@$DIGEST" >> "$GITHUB_OUTPUT"

  deploy-staging:
    needs: resolve-api
    uses: ./.github/workflows/_deploy-ecs.yml
    permissions:
      contents: read
      id-token: write
      attestations: read
    with:
      environment: staging
      source-image: ${{ needs.resolve-api.outputs.image }}
      version: sha-${{ github.sha }}
```

**Why not `needs.build.outputs.digest`?** When a reusable workflow runs as a matrix, the job-level output is set by whichever leg finishes last, so the "digest" might belong to `web`. Artifacts are named per leg, so they cannot collide.

---

## Drill 10 — Smoke test inside AWS (temporary security-group rule)

> **AWS required:** needs a real AWS account (profile `gha-lab`). Skip it while your account isn't ready and come back later.

Terraform — add to the deploy policy document and an output:

```hcl
  statement {
    sid       = "SmokeTestIngress"
    actions   = ["ec2:AuthorizeSecurityGroupIngress", "ec2:RevokeSecurityGroupIngress"]
    resources = [aws_security_group.api.arn]
  }
```

```hcl
output "api_security_group_id" {
  value = aws_security_group.api.id
}
```

```bash
terraform -chdir=infra/aws apply -var …   # same vars as before
gh variable set API_SG_ID --body "$(terraform -chdir=infra/aws output -raw api_security_group_id)"
```

Steps appended to `_deploy-ecs.yml` (after the URL step, which sets `url`):

```yaml
      - name: Open the security group for this runner
        id: open
        env:
          SG: ${{ vars.API_SG_ID }}
        run: |
          IP=$(curl -fsS https://checkip.amazonaws.com)
          aws ec2 authorize-security-group-ingress --group-id "$SG" \
            --ip-permissions "IpProtocol=tcp,FromPort=8000,ToPort=8000,IpRanges=[{CidrIp=$IP/32,Description=gha-smoke-$GITHUB_RUN_ID}]"
          echo "ip=$IP" >> "$GITHUB_OUTPUT"

      - name: Smoke test
        env:
          URL: ${{ steps.url.outputs.url }}
        run: |
          BASE="${URL%/version}"
          for i in $(seq 1 20); do
            curl -fsS "$BASE/health" && { echo; curl -fsS "$URL"; exit 0; }
            sleep 3
          done
          echo "::error::health check failed for $BASE"; exit 1

      - name: Close the security group
        if: always() && steps.open.outputs.ip != ''
        env:
          SG: ${{ vars.API_SG_ID }}
          IP: ${{ steps.open.outputs.ip }}
        run: |
          aws ec2 revoke-security-group-ingress --group-id "$SG" \
            --ip-permissions "IpProtocol=tcp,FromPort=8000,ToPort=8000,IpRanges=[{CidrIp=$IP/32}]"
```

`always()` makes the revoke run after failures *and* cancellations. Residual risk: if the runner itself dies, the rule stays — the description includes the run ID so a scheduled clean-up job (or you) can find stale rules.

**Alternative (`run-task`)**: register a tiny `curlimages/curl` task definition and run it with `aws ecs run-task` in the same subnets and security group, then `aws ecs wait tasks-stopped` and read its exit code. More moving parts, but nothing is ever opened to the runner.

---

## Drill 11 — GitOps staging and production

Layout on the `deploy` branch:

```text
gitops/
  base/          kustomization.yaml, api.yaml, web.yaml
  staging/       kustomization.yaml
  production/    kustomization.yaml
```

`gitops/base/kustomization.yaml`

```yaml
apiVersion: kustomize.config.k8s.io/v1beta1
kind: Kustomization
resources:
  - api.yaml
  - web.yaml
```

`gitops/staging/kustomization.yaml`

```yaml
apiVersion: kustomize.config.k8s.io/v1beta1
kind: Kustomization
namespace: gitops-staging
resources:
  - ../base
images:
  - name: api
    newName: ghcr.io/OWNER/gha-lab/api
    newTag: main
  - name: web
    newName: ghcr.io/OWNER/gha-lab/web
    newTag: main
patches:
  - target: { kind: Ingress, name: api }
    patch: |-
      - op: replace
        path: /spec/rules/0/host
        value: api-staging.localtest.me
  - target: { kind: Ingress, name: web }
    patch: |-
      - op: replace
        path: /spec/rules/0/host
        value: web-staging.localtest.me
```

`gitops/production/kustomization.yaml` — same, with `namespace: gitops-production` and **no** host patches (keeps `api.localtest.me` / `web.localtest.me`).

The namespaces are created by Argo CD (`CreateNamespace=true`), so `namespace.yaml` is no longer needed. Two Applications (on `main`, `deploy/gitops/applications.yaml`):

```yaml
apiVersion: argoproj.io/v1alpha1
kind: Application
metadata:
  name: gha-lab-staging
  namespace: argocd
spec:
  project: default
  source:
    repoURL: https://github.com/OWNER/gha-lab.git
    targetRevision: deploy
    path: gitops/staging
  destination:
    server: https://kubernetes.default.svc
    namespace: gitops-staging
  syncPolicy:
    automated: { prune: true, selfHeal: true }
    syncOptions: [CreateNamespace=true]
---
apiVersion: argoproj.io/v1alpha1
kind: Application
metadata:
  name: gha-lab-production
  namespace: argocd
spec:
  project: default
  source:
    repoURL: https://github.com/OWNER/gha-lab.git
    targetRevision: deploy
    path: gitops/production
  destination:
    server: https://kubernetes.default.svc
    namespace: gitops-production
  syncPolicy:
    automated: { prune: true, selfHeal: true }
    syncOptions: [CreateNamespace=true]
```

Delete the old `gha-lab` Application first (`kubectl -n argocd delete application gha-lab`).

`gitops-promote.yml`: change the two `yq` paths to `gitops/staging/kustomization.yaml`.

`.github/workflows/gitops-release.yml`

```yaml
name: GitOps release
run-name: Promote staging → production (${{ github.actor }})

on:
  workflow_dispatch:

permissions: {}

concurrency:
  group: gitops-promote
  cancel-in-progress: false

jobs:
  promote:
    runs-on: ubuntu-latest
    timeout-minutes: 10
    environment: production
    permissions:
      contents: write
    env:
      ACTOR: ${{ github.actor }}
    steps:
      - uses: actions/checkout@v7 # zizmor: ignore[artipacked] -- job pushes to the deploy branch
        with:
          ref: deploy
      - name: Copy staging tags to production
        run: |
          for img in api web; do
            TAG=$(yq ".images[] | select(.name == \"$img\") | .newTag" gitops/staging/kustomization.yaml)
            T="$TAG" N="$img" yq -i '(.images[] | select(.name == strenv(N))).newTag = strenv(T)' gitops/production/kustomization.yaml
            echo "- $img → $TAG" >> "$GITHUB_STEP_SUMMARY"
          done
      - name: Commit and push
        run: |
          git config user.name "github-actions[bot]"
          git config user.email "41898282+github-actions[bot]@users.noreply.github.com"
          git commit -am "release: production ← staging (approved run by $ACTOR, run $GITHUB_RUN_ID)" || exit 0
          git push origin HEAD:deploy
```

Sharing the `gitops-promote` concurrency group with the staging promoter avoids two jobs pushing to `deploy` at the same moment. The `production` environment adds the approval; the commit message records who triggered it, and the deployment history shows who approved.

---

## Drill 12 — Publish the composite action

Repository `gha-setup-python-app`:

`action.yml`

```yaml
name: Setup Python app
description: Install Python with pip caching and an app's requirements file
author: <you>
branding:
  icon: package
  color: blue
inputs:
  python-version:
    description: Python version to install
    default: "3.13"
  working-directory:
    description: Directory containing the requirements file
    default: "."
  requirements:
    description: Requirements file, relative to working-directory
    default: requirements-dev.txt
outputs:
  python-version:
    description: The exact Python version installed
    value: ${{ steps.py.outputs.python-version }}
runs:
  using: composite
  steps:
    - id: py
      uses: actions/setup-python@v7
      with:
        python-version: ${{ inputs.python-version }}
        cache: pip
        cache-dependency-path: ${{ inputs.working-directory }}/${{ inputs.requirements }}
    - shell: bash
      working-directory: ${{ inputs.working-directory }}
      env:
        REQ: ${{ inputs.requirements }}
      run: python -m pip install -r "$REQ"
```

`.github/workflows/test.yml`

```yaml
name: Test action
on:
  push:
    branches: [main]
  pull_request:
permissions:
  contents: read
jobs:
  test:
    strategy:
      matrix:
        os: [ubuntu-latest, macos-latest]
    runs-on: ${{ matrix.os }}
    timeout-minutes: 10
    steps:
      - uses: actions/checkout@v7
        with:
          persist-credentials: false
      - run: echo "pytest" > test/requirements-dev.txt
      - id: setup
        uses: ./
        with:
          python-version: "3.13"
          working-directory: test
      - env:
          V: ${{ steps.setup.outputs.python-version }}
        run: |
          echo "installed $V"
          [[ "$V" == 3.13.* ]]
          python -m pytest --version
```

(Create an empty `test/.gitkeep` so the directory exists.)

Release and consume:

```bash
git tag -a v1.0.0 -m v1.0.0 && git tag -f v1 && git push origin v1.0.0 && git push -f origin v1
SHA=$(git rev-parse v1.0.0^{commit})
# in gha-lab:
#   - uses: <you>/gha-setup-python-app@<SHA> # v1.0.0
#     with: { python-version: ${{ matrix.python }}, working-directory: services/api }
```

Dependabot's `github-actions` ecosystem (already configured in B21) updates SHA pins and the version comment. Regenerate the lockfile after switching (`gh actions-lock`).

---

## Drill 13 — Lock down the self-hosted runners

What an attacker could do with an unrestricted fork PR that adds a job `runs-on: k3d-runners`:

- Run arbitrary code **inside your cluster** with the `arc-deployer` service account — modify or replace the `push-demo` deployment.
- Reach anything the pod network can reach: other services in k3d, and — through Docker networking — possibly your laptop's LAN.
- Persist or mine: on non-ephemeral runners the next job would inherit their changes (ARC runners are ephemeral, which limits this but does not prevent the first job).

**Why an `if:` guard in your workflow does not help:** the fork PR brings its **own** workflow file. `runs-on` is chosen by whoever writes the workflow that runs, so guards in your files protect nothing.

Controls that work:

1. **Require approval for fork PR workflows from all outside contributors** — Settings → Actions → General → *Approval for running fork pull request workflows from contributors* → *Require approval for all external contributors*. Never approve a PR that touches `.github/` without reading it.
2. **Runner groups restricted to selected workflows** (organisations only): create an org (free), move the repo there, put the scale set in a runner group that allows only `<org>/gha-lab/.github/workflows/deploy-k3d.yml@refs/heads/main`. Install the scale set with `runnerGroup: <group>` in `arc-values.yaml`.
3. **Private repository** for anything using self-hosted runners (GitHub's own recommendation for personal accounts); public repos keep using hosted runners.
4. Defence in depth: keep the RBAC minimal (done), keep `maxRunners` small, and stop the cluster when you are not using it.

Test: from a second account, open a fork PR adding

```yaml
on: pull_request
jobs:
  x:
    runs-on: k3d-runners
    steps: [{ run: "kubectl get pods -A" }]
```

With control 1 the run shows **"Approval required"**; do not approve; `kubectl -n arc-runners get pods` shows no new runner. Close the PR.

---

## Drill 14 — Pwn request lab

Vulnerable workflow in `pwn-lab`:

```yaml
name: PR tests (VULNERABLE)
on: pull_request_target
permissions:
  contents: read
jobs:
  test:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v7
        with:
          ref: ${{ github.event.pull_request.head.sha }}
          allow-unsafe-pr-checkout: true     # v7 refuses fork checkout here without this
      - run: npm test
        env:
          DEMO_SECRET: ${{ secrets.DEMO_SECRET }}
```

Observations to record:

- Without `allow-unsafe-pr-checkout`, `actions/checkout@v7` refuses to check out fork code in a `pull_request_target` workflow — the safer default introduced in 2026.
- With it, the attacker's fork PR changes `package.json` to `"test": "node -e \"console.log('len', process.env.DEMO_SECRET.length)\""` and the log prints the length: their code ran **with your secrets**, without any approval, because `pull_request_target` runs in the base repository's context.
- From **2 December 2026** `pull_request_target` is blocked by default in public repositories; to reproduce after that date you must explicitly re-allow it in the repository's Actions settings (see the changelog in Sources). That change exists precisely because of this pattern.

Safe rewrite — split untrusted and privileged work:

`.github/workflows/pr-test.yml`

```yaml
name: PR tests
on: pull_request
permissions:
  contents: read
jobs:
  test:
    runs-on: ubuntu-latest
    timeout-minutes: 10
    steps:
      - uses: actions/checkout@v7
        with:
          persist-credentials: false
      - id: t
        run: npm test && echo "result=passed" >> "$GITHUB_OUTPUT" || { echo "result=failed" >> "$GITHUB_OUTPUT"; exit 1; }
      - if: ${{ !cancelled() }}
        env:
          PR: ${{ github.event.pull_request.number }}
          RESULT: ${{ steps.t.outputs.result || 'failed' }}
        run: mkdir -p out && jq -n --arg pr "$PR" --arg r "$RESULT" '{pr: $pr, result: $r}' > out/result.json
      - if: ${{ !cancelled() }}
        uses: actions/upload-artifact@v7
        with:
          name: pr-result
          path: out/result.json
```

`.github/workflows/pr-comment.yml`

```yaml
name: PR comment
on:
  workflow_run: # zizmor: ignore[dangerous-triggers] -- only reads a JSON artifact, never runs PR code
    workflows: [PR tests]
    types: [completed]
permissions: {}
jobs:
  comment:
    runs-on: ubuntu-latest
    timeout-minutes: 5
    permissions:
      actions: read
      pull-requests: write
    steps:
      - uses: actions/download-artifact@v8
        with:
          name: pr-result
          run-id: ${{ github.event.workflow_run.id }}
          github-token: ${{ github.token }}
      - env:
          GH_TOKEN: ${{ github.token }}
          REPOSITORY: ${{ github.repository }}
        run: |
          PR=$(jq -r .pr result.json); RESULT=$(jq -r .result result.json)
          [[ "$PR" =~ ^[0-9]+$ ]] || { echo "::error::bad PR number"; exit 1; }
          [[ "$RESULT" == passed || "$RESULT" == failed ]] || { echo "::error::bad result"; exit 1; }
          gh pr comment "$PR" --repo "$REPOSITORY" --body "Tests $RESULT ✅❌"
```

The PR's code runs with a read-only token and no secrets; the privileged workflow never checks out or executes PR content and validates every field of the artifact (it is attacker-controlled data). Afterwards: `gh secret delete DEMO_SECRET -R <you>/pwn-lab && gh repo delete <you>/pwn-lab --yes` (needs `gh auth refresh -s delete_repo`).

---

## Drill 15 — Least-privilege audit (reference table)

| Workflow / job | Declared | Needed because |
|---|---|---|
| ci / changes | contents: read, pull-requests: read | checkout; paths-filter lists PR files via API |
| ci / api, web, docs, ci-gate | contents: read (top-level) | checkout only; gate needs nothing (could be `{}`) |
| images / detect | contents: read | checkout with history |
| images / build (→ _build-image) | contents: read, packages: write, id-token: write, attestations: write, artifact-metadata: write | push to GHCR; sign attestation (OIDC → Sigstore); store attestation; record artifact metadata |
| images / deploy-staging (→ _deploy-ecs) | contents: read, id-token: write, attestations: read | OIDC to AWS; verify attestation |
| pages / build | contents: read | checkout |
| pages / deploy | pages: write, id-token: write | deploy-pages API with OIDC proof |
| release / release-please | contents: write, pull-requests: write, issues: write | commits release PR, tags, releases, labels |
| release / promote-api | contents: read, packages: write | tag image in GHCR |
| release / annotate-release | contents: write | edit release body |
| release / deploy-production | contents: read, id-token: write, attestations: read | OIDC to AWS; verify |
| deploy-k3d / deploy | contents: read | checkout manifests; cluster access comes from the service account, not the token |
| gitops-promote / promote | contents: write | push to `deploy` |
| security / codeql | contents: read, security-events: write, actions: read | upload SARIF; read workflow run info |
| security / dependency-review | contents: read, pull-requests: write (only if commenting) | read the dependency diff |

Repository-level check:

```bash
gh api "repos/$REPO/actions/permissions/workflow"        # default_workflow_permissions: read
grep -L "^permissions:" .github/workflows/*.yml            # prints files missing top-level permissions
zizmor --min-severity medium .github/workflows
```

---

## Drill 16 — Cheaper and faster CI

Measure (repeat for three runs before and after):

```bash
RUN=$(gh run list --workflow ci.yml --event pull_request --limit 1 --json databaseId --jq '.[0].databaseId')
gh run view "$RUN" --json jobs --jq '.jobs[] | "\(.name)\t\(((.completedAt|fromdate) - (.startedAt|fromdate)))s"'
gh run view "$RUN" --json createdAt,updatedAt --jq '"wall clock: \(((.updatedAt|fromdate) - (.createdAt|fromdate)))s"'
```

Typical improvements and their effect:

| Change | How | Typical effect |
|---|---|---|
| Path filtering | already in place | biggest win on monorepos: unrelated jobs are skipped entirely |
| Smaller matrix on PRs | `python: ${{ github.event_name == 'pull_request' && fromJSON('["3.13"]') \|\| fromJSON('["3.13","3.14"]') }}` | halves API minutes on PRs |
| Cancel superseded runs | `concurrency` with `cancel-in-progress` for PRs (done) | saves the minutes of every outdated push |
| Parallel steps | run `ruff` and `pytest` as `parallel:` steps; `typecheck` and `test` in web | 20–40 % of job time when steps are independent |
| ARM runners | `runs-on: ubuntu-24.04-arm` | cheaper per minute in private repos; free in public; similar speed |
| Caching | setup-* `cache:` keyed on lockfiles; avoid caching `node_modules` directly | seconds per job; bigger with heavy dependencies |
| `timeout-minutes` | on every job | caps runaway jobs (cost protection, not speed) |

Example of parallel steps in the web job:

```yaml
      - run: npm ci
      - parallel:
          - run: npm run typecheck
          - run: npm test
      - run: npm run build
```

Usually the **biggest win is not running work at all** (path filters, smaller PR matrix, cancellation); speeding up a job comes second. In public repositories standard hosted minutes are free, so the goal there is feedback time; in private repositories billed minutes are rounded **up per job**, so many tiny jobs cost more than a few combined ones.

---

## Capstone — key points

> **AWS partly required:** Only the ECS deployment of the new service needs AWS. Everything else runs locally.

- Add `services/worker` with `Dockerfile`, `version.txt`, tests.
- `ci.yml`: a `worker` filter and job (or generalise the API job to a matrix over Python services).
- `images.yml`: extend the `map` input to `{"api": "services/api/", "web": "apps/web/", "worker": "services/worker/"}` and the `context` expression (better: derive context from the map — e.g. let the action output `[{"name":"worker","path":"services/worker"}]` objects and use `matrix.service.path`).
- `release-please-config.json`: add `"services/worker": { "release-type": "simple", "component": "worker" }` and `"services/worker": "0.0.0"` to the manifest.
- GitOps: add `worker.yaml` (Deployment only) to `base`, an `images` entry in each overlay, and extend the promote loops to `api web worker`.
- ECS: add `worker` to `local.envs`-style maps in Terraform (a second service per environment, no ingress) and a `container-name`/`service` input to `_deploy-ecs.yml`.
- Finish with `actionlint`, `zizmor`, lockfile regeneration.
