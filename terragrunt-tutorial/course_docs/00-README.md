# Terragrunt Tutorial — Course Guide

A hands-on course on **Terragrunt 1.x** with **HashiCorp Terraform**, for engineers who already know Terraform well. Practice runs on an **Apple Silicon MacBook** (LocalStack + k3d) and on an **AWS account supplied by the student**.

## Files

| File | Module | Use |
|---|---|---|
| `00-README.md` | Course guide | Start here |
| `01-background.md` | Technical background | Theory. Also the **source document for Google NotebookLM** (video, audio overview, quiz) |
| `02-lab-setup.md` | Lab setup | Tools, LocalStack, k3d, AWS profiles, budget alarm, repository skeleton |
| `03-how-tos.md` | How-tos | Part A builds the lab foundation; Part B is a cookbook of techniques |
| `04-examples.md` | Worked examples | Seven complete scenarios |
| `05-drills.md` | Drills | Seventeen graded tasks with acceptance criteria |
| `06-solutions.md` | Solutions | Reference solutions and self-check answers |

## Suggested path

1. Read `01-background.md` (or watch/listen to the NotebookLM lecture generated from it) and take the quiz.
2. Complete `02-lab-setup.md` and its smoke test.
3. Work through `03-how-tos.md` Part A; skim Part B.
4. Run Examples 1 → 7 in order.
5. Do the drills level by level; check solutions only after an honest attempt.

Estimated total: 3–4 days of focused work.

## Using the background with NotebookLM

1. Create a notebook and add `01-background.md` as a source.
2. Optional extra sources for more practical quiz questions: `03-how-tos.md` and `04-examples.md`.
3. Generate the **Video Overview**, **Audio Overview** and a **Quiz**. Suggested steering prompt: *"Audience: experienced Terraform engineers. Focus on Terragrunt's mental model (units, stacks), DRY configuration, dependencies and mocks, orchestration and filters, multi-account authentication, and CI/CD. Include the common pitfalls."*

## Course decisions

| Topic | Decision |
|---|---|
| Terragrunt | 1.x (stable line since 1.0, 2026) — new CLI (`run --all`, `--filter`, `stack`, `backend`) |
| IaC engine | HashiCorp Terraform ≥ 1.10 (1.15 pinned via mise); `TG_TF_PATH=terraform` |
| Prerequisite knowledge | Solid Terraform; no Terraform refresher |
| Local AWS | LocalStack **Hobby** plan (free, account + auth token, non-commercial use) |
| Local Kubernetes | k3d with bundled Traefik |
| Multi-account | Emulated in LocalStack (accounts 111…, 222…, 333…); real AWS uses one sandbox account |
| Real AWS cost | "A few dollars": short-lived `t4g.nano`, optional NAT gateway behind a feature flag |
| CI/CD | GitHub Actions with OIDC (no stored AWS keys) |
| Advanced topics | Explicit stacks, CI/CD, multi-account, testing & policy |
| Solutions | Separate file |
| Language | English |

## Conventions and assumptions (each lives in one place and is easy to change)

- Region `us-east-1` (`live/region.hcl`); Terraform state always in `us-east-1`.
- Repository `~/tg-lab`, layout `live/<target>/<account>/<region>/<unit>`.
- Shared files: `live/root.hcl` (all units) and `live/<target>/target.hcl` (backend + providers per target).
- Module sources use `${get_repo_root()}/modules//<name>`, so the lab must be a Git repository.
- Tools installed with Homebrew and **mise** (pins Terraform and Terragrunt in `mise.toml`, reused by CI).
- Linting with tflint, policy with Checkov, unit tests with `terraform test`.

## Note for the instructor

All configuration was written against the Terragrunt 1.x documentation and current tool versions as of November 2026, but it has not been executed end-to-end in a live environment while preparing this material. Before the first cohort, run Module 2's smoke test and Examples 1, 3 and 4 once, and adjust version pins (LocalStack image tag, Terraform/Terragrunt versions in `mise.toml`, tflint ruleset version, podinfo chart version). Places where behaviour can differ between versions are flagged in the text.
