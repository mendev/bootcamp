# Module 3 — How-tos

**Part A** is your first real session with Claude Code on Team Tasks. Do it once, in order.
**Part B** is a cookbook of short recipes; the examples and drills refer back to them.

Conventions:

- Run everything from `~/projects/team-tasks`.
- `>` at the start of a line means "type this into Claude Code". Lines starting with `$` are your normal shell.
- Read every diff before accepting it. That habit is the whole course in one sentence.

---

# Part A — Your first session

## A1. Explore before you change anything

```text
$ cd ~/projects/team-tasks
$ claude
```

Ask questions. Claude reads files and answers without editing anything.

```text
> Give me a tour of this repository: the folders, how the API, web app and e2e tests fit together, and how I run each part.
> How does validation work in the API? Show me the functions involved.
> Where is pagination implemented, and what happens with page=0 or limit=500?
> Which parts of the app have no tests?
```

Check at least one answer yourself by opening the file it names. Agents are usually right about structure; check details such as edge cases.

> **Career corner.** "How do you get productive in a new codebase?" is a common interview question. A good answer: you ask an agent for a tour and targeted questions, then verify against the code and the tests, and you write down what you learn (A2).

## A2. Create `CLAUDE.md`

```text
> /init
```

Claude drafts `CLAUDE.md` from the code. Open it in your editor and make it yours. A good version for this project is about 30 lines:

```markdown
# Team Tasks

Task board: TypeScript API (Fastify) in `api/`, React web app (Vite) in `web/`,
Playwright + playwright-bdd end-to-end tests in `e2e/`. npm workspaces.

## Commands
- `npm test` — unit tests (API + web); `npm run typecheck`
- `npm run e2e` — end-to-end tests (starts both servers)
- `npm run dev -w api` / `npm run dev -w web` — run locally

## Conventions
- API validation lives in `api/src/tasks.ts` and returns `{ ok, value | error }`; reuse that pattern.
- API tests use `app.inject` with a fixed clock (`new TaskStore(() => new Date(...))`).
- Web: function components, no state libraries; API calls only through `web/src/api.ts`.
- E2E: locate elements by role or label (`getByRole`, `getByLabel`), never by CSS class; no fixed waits.
- Feature files describe behaviour in business language; UI details belong in step definitions.

## Rules
- If a requirement is unclear or a decision could go more than one way, ask before proceeding.
- Plan first for anything that touches more than one file.
- Do not add dependencies without asking.
- Never read or print `.env`.
- Every behaviour change comes with tests; do not weaken or delete existing tests to make them pass.
- Keep changes small and focused; no unrelated refactoring or formatting.
```

```bash
$ git add CLAUDE.md && git commit -m "docs: add CLAUDE.md"
```

> **Career corner.** Your `CLAUDE.md` is a portfolio piece: it shows how you think about conventions and quality. Keep it tidy and real.

## A3. Your first change, plan first

The API returns `404` for `PATCH /api/tasks/abc` because `Number('abc')` is `NaN`. It should return `400` for a non-numeric id.

Switch to plan mode with `Shift+Tab` until the status line shows **plan**, then:

```text
> PATCH and DELETE /api/tasks/:id should return 400 with { "error": "id must be a positive integer" } when the id is not a positive integer. Keep 404 for valid ids that don't exist. Add API tests for both cases. Plan first.
```

Read the plan. Is it limited to `api/src/app.ts` and `api/test/tasks.test.ts`? Does it reuse an existing helper (`parsePositiveInt`)? If not, say so:

```text
> Reuse parsePositiveInt instead of writing a new helper, then go ahead.
```

Approve the plan. Watch Claude edit, run the tests and report.

## A4. Verify and review

```text
> Run npm test and npm run typecheck and show me the result.
```

Then review the change yourself:

```bash
$ git diff
```

Checklist: only the expected files changed; new tests cover `abc`, `0` and `-1`; no existing test was modified; error message matches the request.

```text
> Commit this with a conventional commit message.
> /clear
```

`/clear` empties the context. Start every new task with a clean context unless it builds directly on the previous one.

> **Career corner.** You just did the full loop: explore, plan, implement, verify, review, commit. Practise describing it in 30 seconds with this change as the example.

---

# Part B — Cookbook

## B1. A task prompt template

```text
Goal: <what should be true when done>
Context: <files, patterns to follow, links>
Constraints: <what not to change; no new dependencies; performance/security limits>
Done when: <tests to add; commands that must pass; how to demo it>
Process: plan first; ask me if <specific uncertainty>; small commits.
```

Save variations of this as a skill once you use it often (B7).

## B2. Plan mode

| Action | How |
|---|---|
| Enter or leave plan mode | `Shift+Tab` cycles default → accept edits → plan |
| Plan a single prompt | Start it with `/plan` |
| Start a session in plan mode | `claude --permission-mode plan` |
| Edit the proposed plan yourself | `Ctrl+G` opens it in your editor |
| Make plan mode the project default | `"permissions": { "defaultMode": "plan" }` in `.claude/settings.json` |

When the plan is ready, Claude asks how to proceed: approve with automatic edits, approve and review each edit, or keep planning with your feedback.

## B3. Manage context and sessions

| Command | Use |
|---|---|
| `/clear` | Start fresh for a new task |
| `/compact` | Summarize the conversation so far and continue with less context |
| `claude --continue` | Resume the most recent session in this folder |
| `claude --resume` | Pick an earlier session to resume |
| `/context` | See what is using the context window |

Signs you should clear: the agent repeats an earlier mistake, mixes up two tasks, or forgets a rule from `CLAUDE.md`.

## B4. Stop, undo and recover

- `Esc` interrupts Claude at any point; then give a correction.
- `/rewind` returns the conversation and files to an earlier checkpoint.
- Git is your real safety net: commit before large changes; `git diff`, `git restore <file>` and `git stash` undo anything.

## B5. Permissions and secrets

`.claude/settings.json` (committed, shared with the team):

```json
{
  "permissions": {
    "allow": [
      "Bash(npm test)",
      "Bash(npm run test *)",
      "Bash(npm run typecheck)",
      "Bash(npm run e2e)",
      "Bash(git status)",
      "Bash(git diff *)",
      "Bash(git log *)"
    ],
    "ask": [
      "Bash(git push *)",
      "Bash(npm install *)"
    ],
    "deny": [
      "Read(./.env)",
      "Read(./.env.*)",
      "Bash(cat .env*)",
      "Bash(rm -rf *)"
    ]
  }
}
```

- `/permissions` lists every rule and which file it comes from.
- **Deny always wins** over allow.
- A `Read` deny blocks the file-read tool but not every shell command that could read the file. The extra `Bash(cat .env*)` rule covers the obvious case; sandboxing (macOS, Linux, WSL 2) is the stronger protection.
- Approvals you choose "don't ask again" for are saved in `.claude/settings.local.json` (personal, not committed).

Test it:

```text
> Show me the contents of .env
```

Claude should refuse or be blocked.

## B6. Personal versus project instructions

| File | Scope | Example content |
|---|---|---|
| `CLAUDE.md` in the repository | Everyone on the project | Commands, conventions, rules |
| `~/.claude/CLAUDE.md` | You, in every project | "Explain trade-offs briefly", "Use British English", "Always show the test command you ran" |

Edit either from inside Claude Code with `/memory`. When the agent makes the same mistake twice, add one line.

## B7. Create a skill

`.claude/skills/new-endpoint/SKILL.md`:

```markdown
---
name: new-endpoint
description: Add a new REST endpoint to the Team Tasks API with validation and tests, following project conventions. Use when the user asks for a new API route.
disable-model-invocation: true
---

Add the endpoint described in: $ARGUMENTS

1. Ask me about anything unclear in the request (status codes, validation rules, naming) before writing code.
2. Put validation in `api/src/tasks.ts` using the `{ ok, value | error }` pattern.
3. Add the route in `api/src/app.ts`; return 400 with `{ error }` for invalid input and 404 for unknown ids.
4. Add tests in `api/test/` using `app.inject` and a fixed clock: success, each validation error, not found.
5. Update the API table in `README.md`.
6. Run `npm test` and `npm run typecheck`; show the output.
7. Summarize the change and list anything you were unsure about.
```

Use it:

```text
> /new-endpoint GET /api/stats returning counts of tasks per status
```

`disable-model-invocation: true` means only you can start it; without it, Claude may load the skill on its own when a request matches the description. Commit skills in `.claude/skills/` to share them.

## B8. Create a subagent

`.claude/agents/code-reviewer.md`:

```markdown
---
name: code-reviewer
description: Reviews the current git diff for correctness, tests, security and project conventions. Use after implementing a change and before committing.
tools: Read, Grep, Glob, Bash
model: inherit
---

You are a careful senior reviewer for the Team Tasks project.

1. Run `git diff` (and `git diff --cached`) to see the change. Read CLAUDE.md for conventions.
2. Check: correctness and edge cases; tests cover the behaviour and were not weakened;
   input validation and error handling; security (injection, secrets, unsafe input);
   scope (unrelated changes); naming and readability; consistency with existing patterns.
3. Do not edit files. Report findings as a list ordered by severity:
   blocker, should fix, nit — each with file, line and a concrete suggestion.
4. End with "Approve" or "Request changes".
```

Use it:

```text
> Use the code-reviewer subagent to review my changes.
```

The reviewer reads the diff in its own context and returns only its findings. You can also ask Claude to write a subagent for you ("create a project subagent that…") and then edit the file.

## B9. Hooks: format every edit, protect files

Install Prettier once:

```bash
$ npm install -D prettier && git add package.json package-lock.json && git commit -m "chore: add prettier"
```

`.claude/hooks/format.mjs`:

```js
// PostToolUse hook: format the file Claude just wrote or edited.
import { execFileSync } from 'node:child_process';

let input = '';
process.stdin.on('data', (chunk) => (input += chunk));
process.stdin.on('end', () => {
  const file = JSON.parse(input).tool_input?.file_path ?? '';
  if (/\.(ts|tsx|js|mjs|json|css|md)$/.test(file)) {
    try {
      execFileSync('npx', ['prettier', '--write', file], { stdio: 'ignore' });
    } catch {
      // formatting problems must not block Claude
    }
  }
});
```

`.claude/hooks/protect.mjs`:

```js
// PreToolUse hook: block edits to files the agent must not touch.
let input = '';
process.stdin.on('data', (chunk) => (input += chunk));
process.stdin.on('end', () => {
  const file = JSON.parse(input).tool_input?.file_path ?? '';
  const protectedFiles = [/(^|\/)\.env(\..*)?$/, /package-lock\.json$/, /\.github\/workflows\//];
  if (protectedFiles.some((re) => re.test(file))) {
    console.error(`Blocked: ${file} is protected. Ask the user to change it.`);
    process.exit(2); // exit code 2 blocks the tool call and shows the message to Claude
  }
});
```

Register both in `.claude/settings.json` (merge with the permissions from B5):

```json
{
  "hooks": {
    "PreToolUse": [
      {
        "matcher": "Edit|Write",
        "hooks": [{ "type": "command", "command": "node \"$CLAUDE_PROJECT_DIR\"/.claude/hooks/protect.mjs" }]
      }
    ],
    "PostToolUse": [
      {
        "matcher": "Edit|Write",
        "hooks": [{ "type": "command", "command": "node \"$CLAUDE_PROJECT_DIR\"/.claude/hooks/format.mjs" }]
      }
    ]
  }
}
```

Hooks receive a JSON description of the event on standard input. Unlike a `CLAUDE.md` rule, they run every time.

## B10. Connect a browser with MCP (Playwright)

```bash
$ claude mcp add playwright -- npx -y @playwright/mcp@latest
```

This registers the server for you in this project (local scope). To share it with the team, add `--scope project`, which writes `.mcp.json`; teammates approve it the first time they start Claude Code.

With the app running (`npm run dev -w api` and `npm run dev -w web`):

```text
> Using the Playwright browser, open http://127.0.0.1:5173, add three tasks with unusual titles (very long, emoji, only spaces), move one through all statuses, and report anything that looks wrong, with screenshots.
```

## B11. The TDD loop

```text
> Step 1 only: write failing tests in api/test/ for <behaviour>. Run them and show that they fail for the right reason. Do not change any source file.
```

Review the tests. Then:

```text
> Step 2: implement the minimum code to make these tests pass. Do not modify the tests. If a test looks wrong, stop and tell me.
> Step 3: refactor for readability with all tests green. Show the final diff.
```

## B12. From acceptance criteria to Gherkin to Playwright

```text
> Here are the acceptance criteria for <feature>: <paste>. Write e2e/features/<feature>.feature with one scenario per behaviour, in business language, using existing steps from e2e/steps where possible. List any new steps you need. Do not write step code yet.
```

Review the scenarios with the "product owner" in your head: clear, one behaviour each, no UI details. Then:

```text
> Implement the missing step definitions in e2e/steps using getByRole/getByLabel locators, then run npm run e2e and fix failures without changing the feature file.
```

`bddgen` (part of `npm run e2e`) fails fast if a step has no definition.

## B13. Reproduce a bug

```text
> Bug report: <paste the report>. First reproduce it with a failing automated test (API or e2e, whichever is closer to the report). Do not fix anything yet. Tell me the test name and why it fails.
```

Then: *"List the likely causes with evidence from the code"*, then *"Fix the root cause; keep the test."*

## B14. Review a diff

Ask the main session:

```text
> Review the uncommitted changes as a strict reviewer: correctness, missing tests, security, scope. Don't edit anything.
```

or use the reviewer subagent (B8). Compare both with your own review; note what each missed.

## B15. Git and pull requests

```text
> Create a branch feat/<name>, commit the changes in logical commits with conventional messages, push, and open a pull request with gh. The description must say what changed, why, how it was tested, and anything you were unsure about.
```

Push and PR creation fall under the `ask` rules from B5, so you approve them.

## B16. Non-interactive mode

```bash
$ claude -p "Summarize the failing tests in this output and suggest the most likely cause" < test-output.txt
$ npm test 2>&1 | claude -p "Which tests failed and why? Answer in 5 bullet points."
```

`-p` runs one prompt and prints the answer. The same permission rules apply; add `--permission-mode plan` to make sure nothing is edited.

## B17. Claude in GitHub Actions

Inside Claude Code, in the repository:

```text
> /install-github-app
```

It installs the Claude GitHub App on the repository and walks you through adding the workflow and the authentication secret. Requirements: you are an admin of the repository and the GitHub CLI is logged in (`gh auth login`). Example 8 uses it.

## B18. Onboard to an unfamiliar repository

```text
> I'm new to this repository. In under 300 words: what it does, the main modules, the data flow for one typical request, how to run and test it, and the three riskiest areas to change.
> Draw the main components as a Mermaid diagram.
> What would you put in CLAUDE.md for this repository? Draft it, but don't save it.
```

## B19. Refactor safely

1. Make sure the area has tests; if not, add characterization tests first (tests that record current behaviour).
2. *"Refactor <area> for <goal>. Behaviour must not change: all existing tests stay untouched and green."*
3. Review the diff for hidden behaviour changes.

## B20. Check every dependency the agent proposes

Before approving `npm install <pkg>`:

```bash
$ npm view <pkg> name version repository.url maintainers time.modified
```

Check that it exists, is maintained, has a real repository, and that the name is not a near-miss of a popular package. Prefer the standard library or an existing dependency.

## B21. Parallel tasks with Git worktrees

```bash
$ git worktree add ../team-tasks-feature-x -b feat/x
$ cd ../team-tasks-feature-x && npm install && claude
```

Each worktree has its own files and its own Claude session, so two tasks don't interfere. Remove it with `git worktree remove ../team-tasks-feature-x` when merged.

## B22. Model, usage and status

| Command | Use |
|---|---|
| `/model` | Choose the model for this session (larger for hard design or debugging, smaller for simple edits) |
| `/status` | Account, model, settings in use |
| `/help` | All commands available in your version |

Long sessions full of large file reads use your plan's limits fastest. Focused tasks and `/clear` between them go further.

> **Career corner.** Recipes B5, B7, B8 and B9 together are a small "AI engineering setup". Commit them to your portfolio repository with a short section in its README explaining why each exists.
