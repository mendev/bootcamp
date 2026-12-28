# AI-Assisted Development with Claude Code — Bootcamp Course

A hands-on course for experienced **back-end, front-end and full-stack developers and QA engineers**. You learn to work with a coding agent the way strong teams do — explore, plan, implement, verify, review — on a real TypeScript application, and you build a portfolio and interview stories along the way.

Content is current as of **December 2026**.

## Who it is for

- Developers and QA engineers with solid experience who have used AI tools little or only casually.
- People preparing for interviews where "How do you use AI in your work?" is a standard question.

No DevOps knowledge is needed. Everything runs on your own computer.

## Modules

| File | Module | Use it for |
|---|---|---|
| `01-background.md` | Technical background | Theory; upload to NotebookLM for video, audio, slides and a quiz |
| `02-lab-setup.md` | Lab setup | Claude Code, Node.js, the Team Tasks sample app, smoke test |
| `03-how-tos.md` | How-tos | Part A: your first session. Part B: 22 short recipes |
| `04-examples.md` | Worked examples | 8 complete scenarios (table below) |
| `05-drills.md` | Learning tasks | 14 drills in tracks (BE, FE, QA, all) plus a capstone |
| `06-solutions.md` | Model solutions | Prompts, reference code and review points for every drill |
| `07-notebooklm-prompts.md` | NotebookLM prompts | Studio prompts per part, including QA, developer and interview-coaching audio |
| `starter/team-tasks/` | Sample application | Fastify API, React web app, Playwright + playwright-bdd tests |

### The examples

| # | Example | Track |
|---|---|---|
| 1 | A feature end to end with plan mode (due dates and overdue) | BE + FE |
| 2 | Test-driven development with an agent (search) | BE + FE |
| 3 | Acceptance criteria → Gherkin → Playwright | QA |
| 4 | Reproduce and fix a reported bug | All |
| 5 | Skills and subagents | All |
| 6 | Hooks and exploratory testing through MCP | QA + All |
| 7 | Refactor safely behind tests | BE |
| 8 | Claude in CI with GitHub Actions | All |

## Career thread

Every module ends with a **Career corner**, and every drill has a **career angle**: what to keep for your portfolio, which interview question it prepares you for. By the end you have:

- a public repository with a real `CLAUDE.md`, skills, subagents, hooks and an AI review workflow;
- pull requests that show test-first work and review;
- three STAR stories and prepared answers to the common interview questions (Background §14, capstone).

## Suggested path (about 3 days part-time)

| Day | Read | Do |
|---|---|---|
| 1 | Background §1–§6 | Lab setup; How-tos Part A; recipes B1–B9; Examples 1–2 |
| 2 | Background §7–§10 | Examples 3–6 (QA: 3, 4, 6 first; developers: 4, 5, 7); drills in your track |
| 3 | Background §11–§14 | Example 8; Block E drills; capstone and interview pack |

## Course decisions

| Topic | Decision |
|---|---|
| Course kind | Hands-on, local; no cloud account |
| Sample app | TypeScript full stack: Fastify API, React (Vite) web app, Vitest, Playwright + playwright-bdd |
| Platforms | macOS, Linux, Windows via WSL 2 (native Windows works but commands are written for Bash) |
| Topics beyond core agentic coding | QA track with Gherkin/BDD; skills, subagents, hooks and MCP; Claude Code in GitHub Actions |
| Career angle | Woven through every module and drill |
| Length | About 3 days part-time |

## Cost and access

- A **Claude account with Claude Code access** (a paid plan). Usage limits apply; focused sessions and `/clear` between tasks keep usage reasonable.
- GitHub (free) for the portfolio repository and Example 8.
- No cloud costs.

## Before you start — instructor note

- The course was written against the Claude Code documentation as of December 2026, but it has **not been run end to end**, and the starter app's code was not compiled in this form. Expect small fixes — asking Claude Code to fix the first build error is a fine first exercise.
- Claude Code updates often. If a command or setting in the course behaves differently (for example `/context`, `/rewind`, the subagent creation flow, or the GitHub Action's authentication input), check `/help` and the official documentation. The ideas stay the same.
- Dependencies are installed at current versions (`npm install`), so library APIs may have moved slightly since the course was written.
- Never paste a former or current employer's code, credentials or customer data into an AI tool. Use the course app for practice.

## Main sources

- Claude Code documentation (code.claude.com/docs): setup, permission modes, permissions, skills, subagents, hooks, MCP, GitHub Actions, features overview.
- playwright-bdd documentation (vitalets.github.io/playwright-bdd).
- Playwright and Vitest documentation.
