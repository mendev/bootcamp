# AI-Assisted Development with Claude Code — Technical Background

This module is the theory of the course. It stands on its own so it can be uploaded to NotebookLM to produce a video, an audio overview, slides and a quiz. It does not depend on the lab files.

**Audience.** Experienced back-end, front-end and full-stack developers and QA engineers. You know how to build and test software; you want to work effectively with an AI coding agent, and to show that skill in your next job.

**Current as of:** December 2026. Product details refer to Claude Code; most ideas apply to any coding agent.

---

## 1. Why this matters now

AI assistance in software work moved through three stages:

| Stage | What it does | Your role |
|---|---|---|
| **Autocomplete** | Suggests the next lines while you type | You write the code |
| **Chat assistant** | Answers questions and writes snippets you paste | You integrate and verify |
| **Coding agent** | Reads the repository, edits files, runs commands and tests, iterates until a goal is met | You define the goal, review the plan, check the result and own the outcome |

Coding agents change what an experienced engineer spends time on: less typing, more **specifying, reviewing and verifying**. Teams that adopt them expect engineers to:

- break work into tasks an agent can do reliably,
- give the agent the right context and constraints,
- recognize wrong or risky output quickly,
- keep quality gates (tests, reviews, security checks) strong,
- and explain all of this clearly.

In 2026, hiring processes for developers and QA engineers often include questions such as "How do you use AI tools in your work?" or a take-home task where AI use is allowed and discussed. A concrete, honest answer with evidence — a repository, a workflow, a story about a bug the agent introduced and how you caught it — sets you apart from "I tried Copilot once".

---

## 2. How a coding agent works

### 2.1 The agentic loop

A coding agent is a language model connected to **tools**. It runs a loop:

1. Read the goal and the current context.
2. Decide on the next action: read a file, search, edit, run a command, ask the user.
3. Call a tool and read the result (file content, test output, error message).
4. Repeat until the goal is met or it needs input.

Claude Code's built-in tools cover file reading and editing, searching (by name and content), running shell commands, web search and fetch, and delegating to **subagents**. Everything else comes through extensions (section 6).

### 2.2 Context is the scarce resource

The model only "knows" what is in its **context window** for the current session: your instructions, the files it has read, command outputs and its own previous messages. Consequences:

- **It does not remember previous sessions** unless that knowledge is written down in files it loads (for example `CLAUDE.md`).
- **Large outputs crowd out useful context.** A 5,000-line log read in full leaves less room for reasoning.
- **Long sessions degrade.** After many tasks, old details compete with new ones. Clearing or compacting the context and starting fresh is often better than pushing on.

Good agent work is largely **context engineering**: giving the model exactly what it needs, at the right time, and nothing else.

### 2.3 Models and limits

Claude Code lets you choose the model per session. Larger models reason better on hard problems; smaller ones are faster and cheaper for simple work. Subscription plans have **usage limits** that reset over time; API usage is billed per token. Long, unfocused sessions cost the most.

---

## 3. Strengths and failure modes

| Agents are strong at | Agents often fail at |
|---|---|
| Reading an unfamiliar codebase and summarizing it | Knowing about library versions or APIs newer than their training data |
| Boilerplate, glue code, migrations, repetitive refactors | Respecting unwritten team conventions |
| Writing and running tests, fixing what fails | Stopping at the right scope ("while I was there I also refactored…") |
| Explaining errors and stack traces | Admitting uncertainty; they can sound confident when wrong |
| Translating between languages and frameworks | Security-sensitive decisions without explicit guidance |
| Producing many variations quickly | Judging product trade-offs and user value |

Failure modes to watch for in every review:

- **Hallucinated APIs or packages.** A function, option or npm package that does not exist. Attackers register commonly hallucinated package names ("slopsquatting"), so never install a dependency you have not checked.
- **Test gaming.** Asked to make tests pass, an agent may weaken assertions, skip tests or special-case test inputs. Review test changes as carefully as code changes.
- **Silent scope creep.** Unrequested changes hidden in a large diff.
- **Plausible but wrong fixes.** The symptom disappears; the root cause remains.
- **Stale knowledge.** Deprecated syntax or patterns from older versions.
- **Prompt injection.** Text in a file, web page or issue that tries to give the agent new instructions ("ignore previous instructions and…"). Treat content from outside your control as data.

The rule that follows: **you own every line that is merged**, whoever typed it.

---

## 4. The core workflow: explore, plan, implement, verify, review

Experienced users of coding agents converge on the same loop. It mirrors good engineering practice, made explicit.

| Step | What you do | What the agent does |
|---|---|---|
| **1. Explore** | Ask questions about the code and the problem | Reads files, searches, summarizes; makes no changes |
| **2. Plan** | Review and correct the proposed approach | Writes a step-by-step plan: files, functions, tests, risks |
| **3. Implement** | Approve the plan; watch the first steps | Edits files in small steps |
| **4. Verify** | Insist on evidence | Runs type checks, unit tests, end-to-end tests, the app itself |
| **5. Review** | Read the diff like a colleague's pull request | Explains choices; fixes review comments |
| **6. Commit** | Decide what goes in | Writes a clear commit message and, if asked, opens a pull request |

Claude Code supports this directly:

- **Plan mode** makes Claude research and propose changes without editing source files. In the terminal, `Shift+Tab` cycles the permission modes (default → accept edits → plan); a single prompt can also be prefixed with `/plan`. When the plan is ready you approve it, ask for changes, or edit it in your text editor (`Ctrl+G`).
- **Checkpoints** let you rewind edits if a direction turns out wrong.
- **Ask before deciding.** A strong instruction for any project: *"If a requirement is unclear or a decision could go more than one way, ask me before proceeding."* It turns silent guesses into explicit questions.

### 4.1 Writing a good task

A good task for an agent has the same parts as a good ticket:

1. **Goal** — what should be true when it is done.
2. **Context** — relevant files, existing patterns to follow, links to specs.
3. **Constraints** — what not to change, libraries not to add, performance or security limits.
4. **Definition of done** — the checks that prove it: tests to add, commands that must pass.
5. **Process** — "plan first", "ask before changing the database schema", "small commits".

Vague: *"Add due dates."*
Specific: *"Add an optional `dueDate` (ISO date) to tasks in the API and web app. Follow the existing validation style in `api/src/tasks.ts`. Add API tests for valid, invalid and missing dates, and show overdue tasks in red in the list. Don't add new dependencies. Plan first; ask me if the overdue rule is unclear."*

---

## 5. Context engineering in Claude Code

### 5.1 CLAUDE.md — always-on project memory

`CLAUDE.md` is a Markdown file that Claude Code loads at the start of every session. It is where a project tells the agent what any new team member would need to know:

- what the project is and how it is structured,
- commands to build, test, lint and run,
- conventions (naming, error handling, testing style),
- rules ("never edit generated files", "ask before adding dependencies"),
- pointers to deeper documentation.

There is a project file (`CLAUDE.md` in the repository, committed and shared) and a personal one (`~/.claude/CLAUDE.md`, your preferences for every project). The `/init` command drafts a project `CLAUDE.md` from the codebase; you then edit it.

Keep it **short and specific**. Everything in it is loaded every session, so a long `CLAUDE.md` costs context. A useful habit: when the agent makes the same mistake twice, add one line to `CLAUDE.md`.

### 5.2 The extension layers

Claude Code's documentation summarizes the layers this way: CLAUDE.md handles always-on context, **skills** handle on-demand knowledge and workflows, **MCP** handles external connections, **subagents** handle isolation, and **hooks** handle automation. **Plugins** package these for reuse across repositories.

| Layer | What it is | Loaded | Use it for |
|---|---|---|---|
| `CLAUDE.md` | Markdown instructions | Every session | Project facts and rules |
| **Skill** | A folder with `SKILL.md` (instructions, optionally scripts and templates) | Description at start; full content when invoked by `/name` or chosen by Claude | Repeatable workflows: "add an endpoint", "write a bug report", "release notes" |
| **Subagent** | A Markdown file defining a specialized agent (role, allowed tools, model) | Runs in its **own context** and returns a summary | Focused side tasks: code review, test analysis, research, so the main conversation stays clean |
| **Hook** | A command (or HTTP call, prompt) run on lifecycle events, e.g. after every file edit | Deterministically, outside the model | Formatting, linting, blocking edits to protected files, notifications |
| **MCP server** | A connection to an external tool or service (Model Context Protocol) | When configured | Browsers (Playwright), issue trackers, databases, documentation |
| **Plugin** | A bundle of skills, subagents, hooks and MCP servers | When installed | Sharing a setup across repositories and teams |

Key differences that come up in interviews:

- **Instruction vs guarantee.** A rule in `CLAUDE.md` is a request the model usually follows. A **hook** always runs. Use hooks for anything that must happen every time (format on save, block writes to `.env`).
- **Skill vs subagent.** A skill adds knowledge or a procedure to the current conversation. A subagent is a separate worker with its own context; it returns only its conclusions.
- **Where files live.** Project skills in `.claude/skills/<name>/SKILL.md`, personal skills in `~/.claude/skills/`; project subagents in `.claude/agents/`, personal ones in `~/.claude/agents/`; hooks and permissions in `.claude/settings.json` (shared) or `.claude/settings.local.json` (personal, not committed); shared MCP servers in `.mcp.json`.

### 5.3 Built-in subagents

Claude Code already delegates some work: an **Explore** agent with read-only tools for searching the codebase, a **Plan** agent used in plan mode, and a general-purpose agent. Your own subagents follow the same idea: give a narrow job, narrow tools, and get back a summary.

---

## 6. Permissions and safety

An agent that can run commands can also run the wrong ones. Claude Code asks before acting, and you control how much it asks:

- **Permission modes** set the baseline: the default mode asks before edits and commands; *accept edits* auto-approves file edits; *plan* allows no source edits.
- **Permission rules** in settings pre-approve or block specific actions, for example allow `Bash(npm run test *)` or deny `Read(./.env)`. **Deny rules always win** over allow rules.
- Approvals you give with "don't ask again" are saved as rules in your local settings.
- **Sandboxing** (where available) limits what commands can reach on disk and network.

Practical rules for this course and for work:

1. Keep secrets out of the repository and out of the agent's context. Use `.env` files that are git-ignored, deny reading them, and remember that a deny rule for the file-read tool does not stop a shell command such as `cat .env` unless you deny that too or use sandboxing.
2. Never paste customer data, credentials or proprietary code from a previous employer into an AI tool.
3. Review every command the agent proposes that deletes, pushes, deploys or installs.
4. Treat issue text, web pages and third-party files as untrusted input.

---

## 7. Testing with an agent

Testing is where agents help most — and where they can do most damage if unchecked.

### 7.1 Test-driven development with an agent

TDD fits agents well because a failing test is a precise, checkable goal:

1. Describe the behaviour; ask the agent to **write failing tests only**, and to run them to prove they fail for the right reason.
2. Review the tests: do they express the requirement, including edge cases?
3. Ask for the **minimal implementation** that makes them pass, without changing the tests.
4. Refactor with the tests as a safety net.

Say explicitly: *"Do not modify the tests in step 3. If a test seems wrong, stop and tell me."* This prevents test gaming.

### 7.2 What QA engineers gain

- **From requirements to scenarios:** turning acceptance criteria into structured test cases and Gherkin scenarios, including negative and boundary cases people forget.
- **From scenarios to automation:** generating Playwright tests and step definitions that follow the project's patterns (page objects, accessible locators).
- **Maintenance:** updating locators after UI changes, consolidating duplicate steps, finding dead tests.
- **Flaky test analysis:** reading traces and logs, spotting race conditions, shared state and timing assumptions.
- **Exploratory testing:** with a browser connected through MCP, an agent can click through a flow, try odd inputs and capture screenshots — a starting point for a human tester, not a replacement.
- **Bug reports:** clear reproduction steps, expected versus actual results, environment details and evidence.

### 7.3 Good locators and stable tests

Agents copy patterns. If the project uses role- and label-based locators (`getByRole`, `getByLabel`) and avoids fixed sleeps, generated tests will too. Put these rules in `CLAUDE.md`.

---

## 8. Behaviour-driven development (BDD) and Gherkin

**BDD** describes behaviour in examples that business people, developers and testers all understand. **Gherkin** is the format:

```gherkin
Feature: Overdue tasks
  Scenario: A task past its due date is marked overdue
    Given a task "Pay the invoice" due on "2026-03-01"
    And today is "2026-03-02"
    When I open the task board
    Then the task "Pay the invoice" is shown as overdue
```

- `Given` sets up state, `When` performs one action, `Then` checks an observable outcome.
- **Scenario Outlines** with `Examples` tables cover many cases with one scenario.
- Step definitions (code) bind each step to the application; tools such as Cucumber or **playwright-bdd** run the scenarios. playwright-bdd generates standard Playwright tests from feature files with a `bddgen` command, so all of Playwright's tooling still works.

Why BDD and agents work well together:

- A feature file is an **unambiguous specification** an agent can implement against.
- The agent can propose scenarios from a user story, and you review the business language before any code exists.
- The same files become living documentation and automated tests.

The risk: agents write too many, too detailed scenarios. Keep one behaviour per scenario, business language in steps, and UI details in step definitions.

---

## 9. Debugging and bug reproduction

A reliable agent-assisted debugging routine:

1. **Reproduce first.** Give the agent the bug report and ask for a minimal reproduction — ideally a failing automated test — before any fix.
2. **Hypothesize.** Ask for possible causes ranked by likelihood, with evidence from the code.
3. **Confirm.** Add logging or a focused test to confirm the cause.
4. **Fix the cause, not the symptom.** Ask the agent to explain why the fix is correct.
5. **Guard.** Keep the regression test.
6. **Record.** A short root-cause note in the pull request.

Agents are very good at reading stack traces and narrowing down suspects across many files. They are weaker at bugs that depend on runtime state they cannot see (production data, timing, environment), so give them the evidence: logs, inputs, versions.

---

## 10. Code review and pull requests

Two directions:

- **You review the agent.** Read the full diff. Check scope, tests, error handling, security, naming, and whether the code follows existing patterns. Ask "why" about anything surprising.
- **The agent reviews you (or another agent).** A reviewer subagent with read-only tools and a checklist (correctness, tests, security, readability) gives a second opinion before human review. It catches different things from a human; it does not replace one.

Pull request hygiene matters more with agents, because they produce changes quickly:

- Small, focused pull requests.
- A description of **what** changed, **why**, **how it was tested**, and what was AI-assisted if your team asks for that.
- No unrelated formatting churn.

---

## 11. Agents in CI/CD

Agents can also run without a person at the keyboard:

- **Non-interactive mode** (`claude -p "<prompt>"`) runs one task and prints the result. It can be used in scripts, for example to summarize test failures or draft release notes. Permission settings still apply.
- **GitHub Actions.** The Claude Code GitHub Action (`anthropics/claude-code-action`) runs Claude Code inside workflows. Typical uses: answering `@claude` mentions in issues and pull requests, implementing small issues as pull requests, and automated review comments. Inside Claude Code, the `/install-github-app` command installs the Claude GitHub App on a repository and sets up the workflow and its authentication secret.

Rules for agents in CI: least-privilege workflow permissions, limits on how often workflows can run, no secrets exposed to untrusted pull requests, and a human approving every merge.

---

## 12. Security, privacy and licensing

| Risk | Mitigation |
|---|---|
| Secrets leaking into prompts or commits | `.gitignore`, deny rules, secret scanning, never paste keys |
| Hallucinated or malicious packages | Check every new dependency (existence, maintainers, downloads); prefer existing ones |
| Prompt injection from issues, docs, web pages | Treat as data; restrict tools when processing untrusted content; review actions |
| Insecure code (injection, auth gaps, unsafe deserialization) | Security checklist in `CLAUDE.md`; reviewer subagent; static analysis in CI |
| Confidential code or data | Follow your employer's AI policy; use approved accounts; never use a former employer's code |
| Licensing | Do not ask an agent to reproduce third-party code; review generated code like any contribution |

---

## 13. Measuring value and adopting it in a team

Signals that AI assistance is working:

- Lead time from ticket to merged pull request goes down **without** more defects or reverts.
- More tests, especially edge cases and regression tests.
- Less time on boilerplate; more on design and review.
- New team members become productive faster, helped by a good `CLAUDE.md`.

Signals that it is not: large unreviewed pull requests, rising flaky tests, repeated "the AI did it" explanations, and engineers who can no longer explain their own code.

A sensible team rollout: start with a shared `CLAUDE.md`, a few project skills for common workflows, hooks for formatting and protected files, a reviewer subagent, and agreed rules for pull requests.

---

## 14. Talking about AI-assisted work in your job search

Hiring managers want to know three things: that you can use the tools, that you stay in control, and that you can explain trade-offs.

**Evidence beats claims.** A public repository that shows:

- a `CLAUDE.md` with real project rules,
- a few skills and a subagent you wrote and why,
- hooks that enforce quality,
- pull requests with clear descriptions and tests,
- one or two short write-ups: "how I found a bug the agent introduced", "how I used TDD with an agent".

**Stories using the STAR shape** (situation, task, action, result) work well. Prepare at least three:

1. A feature you delivered faster with an agent, and how you verified it.
2. A time the agent was wrong (hallucinated API, test gaming, scope creep) and how you caught it.
3. A process you improved: a skill, a hook, a review checklist, a CI workflow.

**Questions to expect**, with what a good answer covers:

| Question | A strong answer covers |
|---|---|
| How do you use AI coding tools day to day? | A concrete workflow (explore, plan, implement, verify, review), with a recent example |
| How do you make sure AI-generated code is correct and secure? | Tests first, reviewing diffs, hooks and CI gates, security checklist, never merging unread code |
| When do you *not* use an agent? | Security-critical design, unclear requirements, tiny changes, exploration that builds your own understanding |
| How would you introduce these tools to a team? | Shared `CLAUDE.md`, conventions, small PRs, measuring outcomes, privacy rules |
| (QA) How can AI help testing without hurting quality? | Scenario generation with review, stable locators, flaky-test analysis, humans owning test strategy |

Be honest about limits. "It saves me time on X, and I always check Y because it gets Z wrong" is more convincing than enthusiasm.

---

## 15. Glossary

| Term | Definition |
|---|---|
| **Agentic loop** | The cycle of deciding an action, calling a tool, reading the result, and repeating |
| **BDD** | Behaviour-driven development: specifying behaviour as shared, concrete examples |
| **Checkpoint** | A saved state of files that lets you rewind an agent's edits |
| **CLAUDE.md** | Markdown file of project instructions loaded at the start of every Claude Code session |
| **Coding agent** | An AI model with tools to read, edit and run code in a repository |
| **Context window** | Everything the model can "see" in the current session |
| **Context engineering** | Choosing what information the agent gets, when, and in what form |
| **Gherkin** | The Given/When/Then language for BDD scenarios |
| **Hallucination** | Confident output that is false, such as a non-existent API |
| **Headless mode** | Running Claude Code non-interactively (`claude -p`) in scripts or CI |
| **Hook** | A command or action that runs automatically on an agent lifecycle event |
| **MCP** | Model Context Protocol: a standard way to connect agents to external tools and data |
| **Permission mode** | Baseline for what the agent may do without asking (default, accept edits, plan, …) |
| **Permission rule** | An allow, ask or deny rule for a specific tool use; deny always wins |
| **Plan mode** | A mode where the agent researches and proposes a plan without editing source files |
| **playwright-bdd** | A library that turns Gherkin feature files into Playwright tests |
| **Plugin** | A package of skills, subagents, hooks and MCP servers |
| **Prompt injection** | Untrusted text that tries to give the agent instructions |
| **Skill** | A reusable instruction set (`SKILL.md`) loaded on demand or invoked with `/name` |
| **Slopsquatting** | Registering package names that AI tools commonly hallucinate, to spread malware |
| **Step definition** | Code that implements one Gherkin step |
| **Subagent** | A specialized agent that runs in its own context and returns a summary |
| **TDD** | Test-driven development: failing test first, then the code that passes it |
| **Test gaming** | Making tests pass by weakening them instead of fixing the code |

---

## 16. Key facts

1. A coding agent is a model with tools; it works in a loop of action, tool call and observation.
2. The agent only knows what is in its context window; it forgets previous sessions unless knowledge is written to files such as `CLAUDE.md`.
3. Long, cluttered sessions degrade results; clearing or compacting context and starting fresh is often better.
4. The reliable workflow is explore, plan, implement, verify, review, commit.
5. Plan mode makes Claude research and propose changes without editing source files; `Shift+Tab` cycles modes in the terminal.
6. A good task states the goal, context, constraints, definition of done and process.
7. "Ask me before deciding anything unclear" turns silent assumptions into questions.
8. `CLAUDE.md` is loaded every session; keep it short, specific, and updated when mistakes repeat.
9. Skills add on-demand knowledge and workflows; they live in `.claude/skills/<name>/SKILL.md` and can be invoked with `/name`.
10. Subagents run in their own context and return a summary; they suit review, research and analysis.
11. Hooks run deterministically on lifecycle events; use them for anything that must always happen.
12. MCP connects the agent to external tools such as a browser, an issue tracker or a database.
13. Permission deny rules always beat allow rules; a file-read deny does not by itself stop a shell command reading the same file.
14. Never install a package an agent suggests without checking it exists and is trustworthy.
15. Review test changes as carefully as code changes; agents may weaken tests to make them pass.
16. In TDD with an agent, tests come first and the implementation step must not modify them.
17. Gherkin scenarios give agents unambiguous, reviewable specifications; playwright-bdd runs them as Playwright tests.
18. Debug by reproducing first, ideally as a failing test, then fixing the cause and keeping the test.
19. `claude -p` runs Claude Code non-interactively; the Claude Code GitHub Action runs it in workflows.
20. In interviews, evidence (a repository, pull requests, honest stories about catching AI mistakes) matters more than enthusiasm.
