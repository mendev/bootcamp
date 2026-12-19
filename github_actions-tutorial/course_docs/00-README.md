# GitHub Actions for CI/CD — Crash Course

A hands-on crash course on GitHub Actions, focused on the actions and patterns that make up **continuous integration** and **continuous delivery/deployment**. You build one monorepo (`gha-lab`: a Python FastAPI service and a TypeScript web app) and take it from pull-request checks all the way to production on AWS and on a local Kubernetes cluster.

Content is current as of **November 2026**.

## Modules

| File | Module | Use it for |
|---|---|---|
| `01-background.md` | Technical background | Theory. Written to be uploaded to NotebookLM (video, audio, slides, quiz) |
| `02-lab-setup.md` | Lab setup | Tools on the Mac, GitHub repo and settings, environments, AWS profile, sample app, k3d cluster |
| `03-how-tos.md` | How-tos | Part A: the CI foundation everyone builds first. Part B: 27 short recipes, one feature each |
| `04-examples.md` | Worked examples | 8 complete builds: GHCR + attestations, Pages, release-please, ECS Fargate via OIDC, k3d via ARC, GitOps with Argo CD, custom actions, security hardening |
| `05-drills.md` | Learning tasks | 16 drills with acceptance criteria, plus a capstone |
| `06-solutions.md` | Model solutions | Answers to every drill |
| `07-notebooklm-prompts.md` | NotebookLM prompts | Copy-paste Studio prompts per part and course-wide |

## Suggested path (about 4–5 days part-time)

| Day | Read | Do |
|---|---|---|
| 1 | Background §1–§8 | Lab setup; How-tos Part A; B1–B12 |
| 2 | Background §9–§11 | B13–B22; Examples 1–3; Drills 1–7 |
| 3 | Background §12–§14 | Example 4 (AWS); Drills 8–10; **`terraform destroy`** |
| 4 | — | Examples 5–6 (k3d, ARC, Argo CD); Drill 11, 13 |
| 5 | Background §15–§17 | Examples 7–8; Drills 12, 14–16; capstone (optional) |

## Course decisions

| Topic | Choice |
|---|---|
| CD targets | AWS ECS Fargate via OIDC; local k3d (push via ARC, pull via Argo CD); GitHub-only (GHCR, Pages, Releases) |
| Sample app | Polyglot monorepo: `services/api` (Python 3.13, FastAPI) and `apps/web` (Node 24, TypeScript, Vite) |
| Extra scope | Reusable and custom actions; security and supply chain; runners and scale (self-hosted, ARC); release automation |
| Local tooling | Real runs on GitHub + `actionlint` and `zizmor` locally; `act` optional |
| Repository | Public (free minutes, environments with reviewers, attestations on all plans) — see the self-hosted runner warning in Example 5 and Drill 13 |
| Prerequisites | Git, Docker, basic CI concepts; an AWS account you control; Apple Silicon Mac |

## Costs

- GitHub: free for a public repository on standard hosted runners.
- AWS: Example 4 runs two small ARM Fargate tasks (about $0.03/hour together) plus ECR storage of a few cents. Destroy it the same day; a budget alert is set up in Module 2.
- Local: k3d, ARC and Argo CD run on your laptop.

## Working without AWS

Most of the course runs without an AWS account: GitHub, GHCR, Pages, the local k3d cluster, ARC and Argo CD. Parts that need AWS carry an **AWS required** or **AWS partly required** remark under their heading.

| Module | Needs AWS |
|---|---|
| Lab setup | 2.4 AWS account; one line of the 2.11 smoke test |
| How-tos | B11 (OIDC to AWS); the `terraform destroy` line in B27 |
| Examples | Example 4 (ECS Fargate); the `deploy-staging` snippet in Example 7 |
| Drills and solutions | Drills 6, 8 and 10; the final step of Drill 9; the ECS step of the capstone |

When your account is ready, do them in this order: 2.4 → B11 → Example 4 → the Example 7 snippet → Drills 6, 8, 9 (final step) and 10 → capstone ECS step. Destroy the infrastructure the same day.

## Before you start — instructor note

- The workflows and commands were written carefully against the documentation and changelogs available in November 2026, but the full course has **not been executed end to end**. Expect to fix small things — that is part of the learning.
- GitHub Actions changes fast. Action major versions (table in Module 2) and the 2026 security changes (Background §10) are the most likely to move: check the action's README when a version or input does not work.
- Run `actionlint` and `zizmor` before every push; they catch most mistakes before GitHub does.
