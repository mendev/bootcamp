# Bootcamp Courses

Self-study crash courses for senior DevOps, platform engineering and network security work. Each course pairs a theory module written for **Google NotebookLM** (video, audio, slides, quizzes) with **hands-on labs** you run on your own laptop and, where needed, your own cloud account.

The courses are written with Claude, reviewed by a person, and kept in this repository as plain Markdown so they can be read on GitHub, edited by hand, and later published as a website.

---

## Goals of this repository

1. **Learn fast and in depth.** Each course goes from concepts to real configurations, packet captures, pipelines and failure scenarios, not just "hello world".
2. **Learn in two modes.** Listen and watch the theory (NotebookLM), then practise with examples and graded drills.
3. **Keep it reproducible.** Labs run on an Apple Silicon Mac with containers and, where a course needs one, a sandbox cloud account. Costs are stated up front and every billable step has a clean-up.
4. **Keep it current.** Every course states the month it was verified and lists what is likely to go stale.
5. **Make new courses cheap to create.** The same structure, rules and prompts are used for every course, so Claude can produce a new one in a session and you only review it (see [Creating a new course](#creating-a-new-course-with-claude)).

---

## Courses

| Course | Folder | Kind | Labs run on | Cloud cost | Length |
|---|---|---|---|---|---|
| Terragrunt 1.x with Terraform | [`terragrunt/`](terragrunt/) | Hands-on | Mac (LocalStack, k3d) + AWS sandbox | A few dollars | 3–4 days |
| GitHub Actions for CI/CD | [`github-actions/`](github-actions/) | Hands-on | GitHub + Mac (k3d, ARC, Argo CD) + AWS sandbox | Cents | 4–5 days part-time |
| Security Service Edge and HPE Aruba Networking SSE | [`sse/`](sse/) | Conceptual overview | — (NotebookLM only) | None | 4–6 hours |
| IPSec VPN | [`ipsec-vpn/`](ipsec-vpn/) | Hands-on | Mac (Docker, strongSwan, Wireshark) | None | 3–4 days part-time |
| AI-Assisted Development with Claude Code | [`ai-assisted-dev/`](ai-assisted-dev/) | Hands-on (developers and QA) | Your computer (macOS, Linux, Windows via WSL) + GitHub | None (needs a Claude account with Claude Code) | 3 days part-time |
| Redis and HashiCorp Vault | [`redis-vault/`](redis-vault/) | Hands-on (Dev and Ops tracks) | Your computer (Docker Compose, k3d) | None | 1.5 days part-time |
| Argo CD + Argo Workflows | — | Hands-on | Mac (k3d) | — | *planned* |

> Adjust the folder names in this table if yours differ.

### Suggested order

| Order | Course | Why |
|---|---|---|
| Start here (developers, QA) | AI-Assisted Development, then Redis + Vault (Dev track) | For colleagues who are not DevOps engineers; no cloud needed |
| Alongside | SSE, IPSec VPN, Redis + Vault (Ops track) | No cloud account needed; listen to the SSE course at any time |
| 1 | Terragrunt | Sets up the AWS sandbox account and IaC habits |
| 2 | GitHub Actions | CI, images, OIDC to AWS, first look at Argo CD |
| 3 | Argo CD + Argo Workflows | Deepens GitOps on the GitHub Actions lab |

---

## How a course is built

Every course folder uses the same numbered files. A hands-on course has all of them; a conceptual course replaces the lab modules with topic modules.

| File | Purpose |
|---|---|
| `00-README.md` | Course guide: scope, modules, suggested path, decisions, costs, conventions, instructor note |
| `00-README.html` | The course guide as an HTML slide deck (open locally in a browser) |
| `01-background.md` | Theory. Stands alone so NotebookLM can turn it into video, audio, slides and a quiz. Ends with a glossary and about 20 key facts |
| `02-lab-setup.md` | Tools, accounts, repository skeleton, local clusters or containers, budget alarm, smoke test, version table |
| `03-how-tos.md` | Part A: the foundation everyone builds first. Part B: short recipes, one feature each |
| `04-examples.md` | Complete worked scenarios: goal, files, run, verify, discussion, clean-up |
| `05-drills.md` | Graded tasks with **acceptance criteria**, grouped in levels or blocks, plus an optional capstone |
| `06-solutions.md` | Model answers for every drill |
| `07-notebooklm-prompts.md` (or `08-`) | Copy-paste NotebookLM Studio prompts per module or part, and course-wide. Never uploaded as a source |

Conceptual courses (for example SSE) use `01-…` to `06-…` as topic modules, a glossary/self-check module, and the prompts file.

### Conventions used in every course

- **Dated content:** each README says "current as of <month year>"; versions are listed with the month they were checked.
- **Instructor note:** each README says honestly what was not executed end to end.
- **Costs and clean-up:** every billable step states its cost and ends with a clean-up step; a budget alarm comes first.
- **AWS remarks:** parts that need a real AWS account carry an **AWS required**, **AWS partly required** or **AWS optional** remark under their heading, so the rest can be done locally while an account is not ready.
- **Security by default:** no long-lived cloud keys in CI (OIDC), least privilege, lab secrets marked as lab-only, private keys out of Git.
- **Infrastructure code:** Terraform modules use `versions.tf`, `variables.tf`, `main.tf`, `outputs.tf` and `README.md`, with descriptions on every variable and output.

---

## Taking a course

1. Open the course's `00-README.html` (or `00-README.md`) and check prerequisites, cost and any dated items.
2. Upload `01-background.md` to a NotebookLM notebook and generate outputs with the prompts in the course's prompts file.
3. Follow `02-lab-setup.md` until its smoke test passes.
4. Work through how-tos → examples → drills. Open the solutions only after an honest attempt.
5. Run the clean-up steps and check billing when you finish a cloud-based course.

### Shared environment

| Item | Setup |
|---|---|
| Laptop | Apple Silicon Mac, Homebrew, `mise` for pinned tool versions |
| Containers | Docker runtime (OrbStack or Docker Desktop) |
| Local Kubernetes | k3d |
| AWS | AWS Organization with a **sandbox** member account; access through IAM Identity Center; CLI profiles such as `tg-lab` and `gha-lab` point at the sandbox account |
| GitHub | A public lab repository per hands-on course where the course needs one |

---

## Creating a new course with Claude

New courses are produced by Claude following the rules in [`CLAUDE.md`](CLAUDE.md). There are two ways to work.

### Option A — In the Claude app (how the existing courses were made)

1. Start a new chat and paste the **course request prompt** below, filled in.
2. Attach one existing course's `00-README.md` and `CLAUDE.md` so Claude copies the structure and rules.
3. Answer Claude's **intake questions**. Claude must ask before deciding anything unclear.
4. Claude researches current versions and changes, writes the modules, validates code blocks, and delivers the files (usually as a zip with one folder per course).
5. Review, then commit the folder to this repository on a branch and open a pull request.

### Option B — Claude Code in this repository

1. Clone the repository and start Claude Code at the repository root. It reads `CLAUDE.md` automatically.
2. Paste the course request prompt. Claude Code asks the intake questions, creates `<course-folder>/` with all modules, runs the validation checks from `CLAUDE.md`, and updates the course table in this README.
3. Ask it to commit on a new branch and open a pull request; review the PR like any other change.

Option B is better for **updating** existing courses (it sees every file and can fix cross-references); Option A works anywhere, including from a phone.

### Course request prompt

Copy, fill in the angle-bracket parts, and delete lines that do not apply.

```text
Create a new bootcamp course for this repository, following CLAUDE.md and the structure of the existing courses.

Course name: <name, e.g. "Argo CD and Argo Workflows">
Subject and focus: <what to teach and what to emphasize>
Why I need it: <role, project or onboarding context>
Topics that must be included: <list>
Course kind: <hands-on with labs | conceptual overview for NotebookLM only>
My level in this subject: <none | some, rusty | solid>
Lab environment: <local Mac only | local + AWS sandbox | GitHub + local | other>
Constraints: <budget, time, anything currently unavailable, e.g. AWS quota pending>
Reuse from earlier courses: <e.g. the gha-lab repository and k3d cluster>
Outputs: README, background (NotebookLM source), lab setup, how-tos, examples, drills, solutions, NotebookLM prompts, and the HTML course guide.

If anything is unclear, or a decision is needed, ask me before proceeding. Do not decide by yourself.
```

### Intake questions Claude should ask

These decide the shape of a course. If the request does not answer them, Claude asks, with a recommended option first.

| Topic | Typical options |
|---|---|
| Course kind | Hands-on with labs · conceptual overview |
| Lab targets | Local containers · k3d · LocalStack · AWS sandbox · GitHub repository |
| Sample application | Reuse an earlier lab · small polyglot app · none |
| Scope beyond the listed topics | Advanced topics specific to the subject |
| Depth | Practitioner · packet- or internals-level |
| Local tooling | Real runs + linters · local emulation |
| Prerequisites | What the learner already knows |
| Format | Same as existing courses · extra outputs (e.g. no HTML deck) |

### Review checklist (before merging a new course)

- [ ] Every module listed in the course README exists and the numbering is consistent.
- [ ] `01-background.md` reads well on its own (no references to lab files).
- [ ] Every drill has acceptance criteria and a solution.
- [ ] Every billable step has a cost note and a clean-up step; AWS remarks are present.
- [ ] Versions table filled in with the month checked; "current as of" set.
- [ ] Instructor note states what was not run end to end.
- [ ] Code blocks parse (YAML, HCL formatting, shell syntax) — see `CLAUDE.md`.
- [ ] No real secrets, account IDs or personal data in the files.
- [ ] `00-README.html` opens and pages through correctly.
- [ ] This README's course table and suggested order are updated.

### Keeping courses current

- When a course's "current as of" date is more than about six months old, or one of its dated items has passed, ask Claude to review it: *"Review `<folder>/` against current documentation and releases; list proposed changes for my approval before editing."*
- Fixes that came up while taking a course (for example a command that changed) go in as small pull requests, with a line in the course README's change notes.

---

## Repository conventions

- One folder per course, lowercase with hyphens (`ipsec-vpn/`, `github-actions/`).
- Commit messages: `course(<folder>): <change>` for course content, `repo: <change>` for repository-level files.
- Never commit real credentials, PSKs, private keys, cloud account IDs, captures (`*.pcap`) or Terraform state.
- Generated files from labs stay in the lab working directories on your machine, not in this repository.

## Roadmap

- **Argo CD + Argo Workflows** course, reusing the GitHub Actions lab.
- A **website** built from these Markdown files, specified with Gherkin feature files and built with Claude Code agents.
