# CLAUDE.md — Rules for creating and maintaining courses

This repository holds self-study bootcamp courses. Read this file before creating or changing a course. The human owner reviews everything you produce.

## 1. Ask, do not assume

- If a requirement is unclear, or a decision could reasonably go more than one way, **ask the owner before proceeding**. Offer options with a recommended one first.
- Ask the intake questions in `README.md` ("Intake questions Claude should ask") before writing a new course, unless the request already answers them.
- Before changing existing courses across many files, present the list of proposed changes and wait for approval.

## 2. Course folder structure

Create one folder per course at the repository root, lowercase with hyphens. Use these files:

| File | Required for | Content |
|---|---|---|
| `00-README.md` | All | Purpose, file table, suggested day-by-day path, course decisions table, costs, conventions, instructor note, place in the series, main sources |
| `00-README.html` | All | The README as an HTML slide deck (section 7) |
| `01-background.md` | All | Standalone theory for NotebookLM: numbered sections, tables, examples, glossary, ~20 key facts |
| `02-lab-setup.md` | Hands-on | Tools (Homebrew, mise), accounts, repository skeleton, environment, budget alarm, smoke test, version table with month checked |
| `03-how-tos.md` | Hands-on | Part A foundation (in order), Part B recipes (one feature each) |
| `04-examples.md` | Hands-on | 7–8 complete scenarios: goal, files, run, verify, discussion, clean-up |
| `05-drills.md` | Hands-on | ~16 drills with difficulty (★/★★/★★★ or levels), goal, constraints, **acceptance criteria**; optional capstone |
| `06-solutions.md` | Hands-on | Model answers for every drill, in a separate file |
| `07-notebooklm-prompts.md` | All | Studio prompts per part (video, audio, slides) and course-wide (quiz, flashcards, mind map, infographic, reports). Never uploaded as a source |

Conceptual courses: topic modules `01-…` to `06-…`, a glossary / key facts / self-check module, and the prompts file. No lab modules.

## 3. Writing rules

- English, plain and direct. Short sentences. Tables for comparisons and parameters.
- The background module must make sense **without** the lab files. Name sections with numbers (`## 1. …`) so prompts can refer to them (§1–§5).
- Target audience: an experienced engineer. Do not explain basics the prerequisites already cover.
- Use realistic placeholders (`<you>`, documentation IP ranges such as 198.51.100.0/24, `example.test` domains). Mark lab secrets as lab-only.
- No personal data about the owner or anyone else in course files.

## 4. Research and dating

- Look up current versions, deprecations, pricing and dated platform changes before writing. Do not rely on memory for anything that changes.
- Put "current as of <month year>" in the README and a version table (component, version, month checked) in the lab setup.
- List time-sensitive items (deadlines, deprecations) prominently in the README.
- End the README with the main sources.

## 5. Labs and infrastructure

- Labs run on an Apple Silicon Mac. Prefer local options (containers, k3d, LocalStack) where they teach the same thing.
- Real cloud work uses the owner's **AWS sandbox member account** through IAM Identity Center profiles (one profile per course, e.g. `tg-lab`, `gha-lab`); commands always pass `--profile` or set `AWS_PROFILE`.
- Every billable step: a cost note before it, a clean-up step after it. A budget alarm comes before anything billable.
- Every part that needs real AWS carries a remark directly under its heading:
  - `> **AWS required:** needs a real AWS account (profile `<p>`). Skip it while your account isn't ready and come back later.`
  - `> **AWS partly required:** <which step>. Everything else runs locally.`
  - `> **AWS optional:** <why it also works without AWS>.`
  The README lists these parts in a "Working without AWS" section.
- CI never stores long-lived cloud keys; use OIDC.
- **Terraform modules** always use five files: `versions.tf`, `variables.tf`, `main.tf`, `outputs.tf`, `README.md`. Every variable and output has a `description`. No `provider` or `backend` blocks in modules when Terragrunt generates them.
- Security warnings go next to risky setups (self-hosted runners on public repos, weak crypto, Aggressive Mode, etc.).

## 6. Validation before delivering

Run what is available and fix what fails:

- YAML code blocks parse (`python3 -c 'import yaml,sys; …'` over every ```yaml block).
- `terraform fmt -check` on extracted HCL, `actionlint` / `zizmor` on workflows, `shellcheck` on scripts, when the tools are installed.
- Braces and fences are balanced; cross-references (Example N, Drill N, How-to BN, §N) point to things that exist.
- Names, addresses, profiles and versions are consistent across modules.

State in the README's instructor note what was **not** executed end to end.

## 7. HTML course guide (`00-README.html`)

- One self-contained HTML file built from the README: about 10–12 slides (title with key facts and the file tree, what you build, scope, modules, suggested path, examples, drills, decisions, before you start, NotebookLM, place in the series).
- Reuse the layout of an existing course's `00-README.html` (top bar, Contents, Read all, arrow keys and swipe, copy-prompt buttons, light and dark themes) and give the new course its own accent colour.
- It must work at phone width without horizontal scrolling.

## 8. Repository workflow

- Work on a branch; commit messages `course(<folder>): <change>` or `repo: <change>`.
- After adding a course, update the course table and suggested order in `README.md`.
- Never commit secrets, private keys, captures, Terraform state or real account IDs.
- Open a pull request for the owner to review.
