# Module 5 — Learning Tasks (Drills)

Each drill gives you a goal, constraints and **acceptance criteria**. Try it on your own first; model answers are in Module 6. Difficulty: ★ basic, ★★ intermediate, ★★★ advanced.

Do the drills in order within a block. Blocks map to the examples they build on.

| Block | Drills | Builds on |
|---|---|---|
| A — Workflow fundamentals | 1–4 | Module 3 Part A |
| B — Build and publish | 5–7 | Examples 1–3 |
| C — Deploy | 8–11 | Examples 4–6 |
| D — Reuse | 12 | Example 7 |
| E — Security and runners | 13–16 | Examples 5, 8 |

---

## Block A — Workflow fundamentals

### Drill 1 ★ — Skip CI for docs-only changes, without blocking merges

Changes that touch only `**/*.md` should not run the Python or Node jobs, **but** the required `CI gate` check must still report success so the PR can merge.

**Acceptance criteria**
- A PR that edits only `README.md` merges with `CI gate` green and the `api`/`web` jobs shown as *skipped*.
- A PR that edits `services/api/app/main.py` still runs the API job.
- You did **not** use `paths-ignore` at the workflow level (explain in one sentence why that would break the required check).

### Drill 2 ★ — Fail fast, but keep the matrix informative

Add Python 3.12 to the API matrix and mark it **experimental**: a failure in 3.12 must not fail the workflow, but must be visible.

**Acceptance criteria**
- Matrix has three legs; 3.12 uses `continue-on-error`.
- Deliberately break 3.12 only (e.g. a step `if: matrix.python == '3.12'` that runs `exit 1`): the run is green overall and the 3.12 leg shows a failure annotation.
- `fail-fast` behaviour is explained in a comment in the YAML.

### Drill 3 ★★ — A job summary with test results

Make the `api` job publish a Markdown table in the job summary: Python version, tests passed, failed, skipped, duration — parsed from the JUnit XML.

**Acceptance criteria**
- Summary appears even when tests fail (`if: always()` or `!cancelled()` — choose and justify).
- No third-party action; a few lines of Python or `yq`/shell are fine.
- Untrusted data (test names) is not interpolated with `${{ }}` into a script.

### Drill 4 ★★ — Nightly build with timezone and manual override

Create `nightly.yml` that runs the full CI at 02:30 **Asia/Jerusalem** time on weekdays, and can also be started manually with a `python` input (choice: `3.13`, `3.14`).

**Acceptance criteria**
- Uses the `timezone` key on the schedule.
- Manual runs use only the selected Python; scheduled runs use both.
- The run name (`run-name`) shows `nightly` or `manual (<python>)`.

---

## Block B — Build and publish

### Drill 5 ★★ — Multi-arch images

Make `_build-image.yml` produce `linux/amd64` **and** `linux/arm64` images, while PR builds (add a `pull_request` trigger to `images.yml`) build **amd64 only and do not push**.

**Acceptance criteria**
- `docker buildx imagetools inspect ghcr.io/<you>/gha-lab/api:main` lists two platforms.
- A PR run builds but pushes nothing, needs no `packages: write`, and skips attestation.
- The GHA cache is still used in both cases.

### Drill 6 ★★ — Verify before you deploy

> **AWS required:** needs a real AWS account (profile `gha-lab`). Skip it while your account isn't ready and come back later. It changes the ECS deploy workflow from Example 4.

Add a step to `_deploy-ecs.yml` that refuses to deploy an image that has no valid build-provenance attestation from **this repository's** `_build-image.yml`.

**Acceptance criteria**
- Uses `gh attestation verify` with `--repo` and `--signer-workflow`.
- Deploying an image you built and pushed by hand from your laptop fails at this step.
- The job has only the permissions it needs to read attestations.

### Drill 7 ★★ — Release notes with the image digest

When release-please creates an API release, append to the GitHub Release body the image reference `ghcr.io/<you>/gha-lab/api@sha256:…` and the `gh attestation verify` command a consumer should run.

**Acceptance criteria**
- Release body for the next API release contains the digest that `promote-api` produced.
- Uses `gh release edit` (or the API) with the GITHUB_TOKEN; the job declares `contents: write` only.
- Works even though the release was created by another job in the same run.

---

## Block C — Deploy

### Drill 8 ★★ — Manual rollback workflow for ECS

> **AWS required:** needs a real AWS account (profile `gha-lab`). Skip it while your account isn't ready and come back later.

Create `rollback-ecs.yml` (manual) with inputs `environment` (choice) and `version` (string, e.g. `0.2.0` or `sha-<commit>`). It redeploys that version through the existing `_deploy-ecs.yml`.

**Acceptance criteria**
- Uses `workflow_dispatch` choice input and calls the reusable workflow (no copy-paste of deploy steps).
- Rolling back production still requires approval.
- The workflow fails early with a clear error if the requested tag does not exist in GHCR.

### Drill 9 ★★★ — Per-leg outputs from a matrix of reusable workflows

> **AWS partly required:** You can check the per-leg digest handling without AWS; only the final `deploy-staging` run needs ECS from Example 4. Everything else runs locally.

In Example 7, matrix outputs from `_build-image.yml` collide. Make the staging deployment use the **digest** of the API build again.

**Acceptance criteria**
- Each matrix leg records its digest somewhere unique (hint: artifacts named per service, or a small JSON file per leg).
- `deploy-staging` uses `…/api@sha256:…`, not a tag.
- Explain in two sentences why `needs.build.outputs.digest` is not safe here.

### Drill 10 ★★★ — Post-deploy smoke test inside AWS

> **AWS required:** needs a real AWS account (profile `gha-lab`). Skip it while your account isn't ready and come back later.

The hosted runner cannot reach the ECS task (security group). Add a real smoke test without opening the security group to the internet.

**Acceptance criteria**
- Choose one: run a one-off Fargate task (`aws ecs run-task`) in the same security group that `curl`s the API's private IP; **or** temporarily authorise the runner's IP for the duration of the job and **always** revoke it.
- The deploy job fails if `/health` is not OK.
- IAM changes are made in Terraform, scoped to the minimum.
- If you chose the temporary-rule option, the revoke step runs even when the smoke test fails or the job is cancelled.

### Drill 11 ★★ — GitOps environments

Extend Example 6 with two overlays on the `deploy` branch: `gitops/staging` (auto-promoted from `main`) and `gitops/production` (promoted only by a manual workflow that copies the staging tag).

**Acceptance criteria**
- Two Argo CD Applications, namespaces `gitops-staging` and `gitops-production`.
- `gitops-promote.yml` only touches the staging overlay.
- New `gitops-release.yml` (manual, with `environment: production` for approval) copies the current staging tags into production and pushes.
- `git log origin/deploy` shows who/what promoted each change.

---

## Block D — Reuse

### Drill 12 ★★ — Publish the composite action as a versioned action

Move `.github/actions/setup-api` to its own public repository `gha-setup-python-uv` (or similar), add a `README`, tag it `v1.0.0` and a moving `v1` tag, and consume it from `gha-lab` by **SHA**.

**Acceptance criteria**
- The action has `name`, `description`, `branding`, inputs with defaults and at least one output (e.g. the resolved Python version).
- A workflow in the action repository tests the action on `ubuntu-latest` and `macos-latest`.
- `gha-lab` pins it as `<owner>/gha-setup-python-uv@<sha> # v1.0.0` and Dependabot is configured to update it.

---

## Block E — Security and runners

### Drill 13 ★★ — Lock down the self-hosted runners

The ARC runners from Example 5 are attached to a public repository. Make sure **only** the deploy workflow on `main` can use them.

**Acceptance criteria**
- Explain (three bullet points) what an attacker could do with a fork PR that targets `runs-on: k3d-runners` if nothing is restricted.
- Apply at least two controls, e.g.: fork-PR approval for all outside contributors; a runner group (organisation feature — if you have a personal account, explain the alternative); a guard job `if: github.event_name != 'pull_request'`; moving deployment to a private repository.
- A test PR that adds a job with `runs-on: k3d-runners` does **not** execute on your cluster.

### Drill 14 ★★ — Pwn request: find it, exploit it in a sandbox, fix it

Create a throwaway public repo `pwn-lab` with a workflow on `pull_request_target` that checks out the PR head and runs `npm test`. From a second GitHub account (or ask a friend), open a fork PR that prints a secret's length.

**Acceptance criteria**
- Document what happened with `actions/checkout@v7` defaults (it should refuse the fork checkout) and what you had to change to reproduce the vulnerable behaviour.
- Rewrite it safely: `pull_request` for untrusted code + `workflow_run` for the privileged part (e.g. commenting on the PR), with artifacts treated as untrusted input.
- zizmor reports no `dangerous-triggers`/`artipacked` high findings on the fixed version.
- Delete the repo and the secret afterwards.

### Drill 15 ★★ — Least-privilege audit

For every workflow in `gha-lab`, produce a table: job → permissions declared → permissions actually needed → why.

**Acceptance criteria**
- Repository default is `read`; every workflow has a top-level `permissions: {}`.
- No job has `write-all`, `contents: write` without a push/release, or `id-token: write` without OIDC.
- `zizmor --min-severity medium` is clean (or each remaining finding has an inline justification).

### Drill 16 ★★★ — Make CI cheaper and faster

Measure, then improve, the wall-clock time and billed minutes of `CI` on a typical PR.

**Acceptance criteria**
- Before/after numbers from `gh run view --json jobs` (durations) for three runs each.
- Apply at least three of: dependency caching tuned (keys and restore-keys), `timeout-minutes` everywhere, `concurrency` cancellation, parallel steps (`background: true`) for lint+typecheck, ARM runners (`ubuntu-24.04-arm`), path filtering, smaller matrix on PRs vs `main`.
- Explain which change gave the biggest win and why.

---

## Capstone (optional, ★★★)

> **AWS partly required:** Only step 4's "ECS staging" deployment needs AWS. Everything else runs locally.

Put it all together for a third service `services/worker` (a Python script that logs a message every 10 seconds):

1. CI with path filtering and the composite action.
2. Image built by the reusable workflow (dynamic matrix picks it up automatically from the `map`).
3. Independent version via release-please.
4. Deployed to k3d via GitOps (staging overlay) and to ECS staging.
5. Pinned, locked, zizmor-clean.

**Acceptance criteria:** a single `feat(worker): …` PR results — after merge and the release PR — in a `worker-v0.1.0` release, an attested image, and the worker running in both targets, with no changes needed to existing reusable workflows other than configuration.
