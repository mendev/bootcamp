# Module 4 — Worked Examples

Eight complete scenarios on Team Tasks. In this course the agent writes most of the code, so each example gives you the **prompts**, what a good result looks like, the **review checklist**, and how to verify. Your job is to steer, check and decide.

| # | Example | Track | You practise |
|---|---|---|---|
| 1 | A feature end to end with plan mode | BE + FE | Specifying, planning, cross-layer changes |
| 2 | Test-driven development with an agent | BE + FE | Tests first, preventing test gaming |
| 3 | From acceptance criteria to Gherkin to Playwright | QA | BDD, step reuse, stable locators |
| 4 | Reproduce and fix a reported bug | All | Failing test first, root cause |
| 5 | Skills and subagents | All | Reusable workflows, isolated review |
| 6 | Hooks and exploratory testing through MCP | QA + All | Deterministic gates, a browser for the agent |
| 7 | Refactor safely behind tests | BE | Characterization tests, behaviour-preserving change |
| 8 | Claude in CI with GitHub Actions | All | Automated review, `@claude` in pull requests |

Before each example: `git status` is clean, you are on `main`, and Claude Code starts fresh (`/clear` or a new session). Create a branch per example (`git switch -c ex1-due-dates`) and merge it through a pull request; that history becomes your portfolio.

---

## Example 1 — A feature end to end with plan mode

### Goal

Add optional **due dates** and show **overdue** tasks. It touches the API, the web app and the tests — a typical full-stack ticket.

### The ticket

```text
Goal: tasks can have an optional due date; overdue tasks are visible at a glance.

Context: validation pattern in api/src/tasks.ts; API tests in api/test/tasks.test.ts use a fixed clock;
web calls go through web/src/api.ts; UI in web/src/App.tsx.

Requirements:
- dueDate is optional, format YYYY-MM-DD, accepted on create and update; null clears it.
- GET /api/tasks?overdue=true returns tasks whose dueDate is before today (UTC) and whose status is not done.
- The web form has a "Due date" input; the list shows the date, and overdue tasks are marked "overdue" (text, not only colour).

Constraints: no new dependencies; no changes to existing API behaviour.

Done when: API tests for valid, invalid, missing and cleared dates and for the overdue filter;
a web unit test for an isOverdue helper; npm test, npm run typecheck and npm run e2e pass.

Process: plan first. Ask me if anything about "today" or time zones is unclear.
```

### Run

```text
$ git switch -c ex1-due-dates && claude
```

Enter plan mode (`Shift+Tab`) and paste the ticket.

### What a good plan looks like

- Asks at least one question, for example *"Should 'today' be computed with the store's injected clock so tests are deterministic?"* — the answer is yes.
- Changes: `Task` type and validation in `tasks.ts`; `overdue` filter in `list()`; query parsing in `app.ts`; `dueDate` in `web/src/api.ts`; an `isOverdue(task, today)` helper with tests; form input and list display in `App.tsx`.
- Tests listed before implementation.

If the plan computes "today" with `new Date()` inside `list()`, push back: the store already takes a clock for exactly this reason.

### Review checklist

- [ ] `dueDate` rejected for `2026-13-01`, `tomorrow`, `2026-1-5`; accepted for `2026-03-01`; `null` clears it.
- [ ] Overdue uses the injected clock; `done` tasks are never overdue.
- [ ] Existing tests unchanged; new tests cover each rule.
- [ ] UI marks overdue with text (accessibility), not only colour.
- [ ] No new dependency in any `package.json`.
- [ ] README API table updated.

### Verify

```bash
$ npm test && npm run typecheck && npm run e2e
$ npm run dev -w api   # and in a second terminal: npm run dev -w web
```

Add a task due yesterday and one due tomorrow; check the list and `http://127.0.0.1:3000/api/tasks?overdue=true`.

Then commit, push and open a pull request (How-to B15).

> **Career corner.** Interview story: "I gave the agent a ticket with explicit done criteria, it proposed computing 'today' with the system clock, I pointed it to the injected clock to keep tests deterministic." It shows you steer design, not just accept output.

---

## Example 2 — Test-driven development with an agent

### Goal

Add **text search**: `GET /api/tasks?q=invoice` matches titles case-insensitively, and the web app gets a search box. Strictly test-first.

### Run

```text
$ git switch main && git switch -c ex2-search && claude
```

**Step 1 — tests only**

```text
> Step 1 of TDD. Write failing API tests in api/test/ for a new q query parameter on GET /api/tasks:
> - matches a substring of the title, case-insensitive ("INV" finds "Pay invoice")
> - combines with status and assignee filters
> - trims whitespace; an empty q means no filter
> - total and pagination reflect the filtered set
> Run the tests and show that they fail for the right reason (missing behaviour, not a syntax error). Do not change any source file.
```

Review the tests before going on. Ask yourself: what is missing? A good addition: *"Also test that q containing regex characters like '.*' is treated as plain text."*

**Step 2 — implementation**

```text
> Step 2: implement the minimum code in the API to pass these tests. Do not modify any test. If a test seems wrong, stop and tell me.
```

**Step 3 — front end, test first again**

```text
> Now the web app: add a pure function buildTaskQuery({ status, q }) in web/src/api.ts that returns the query string, with unit tests first (step 1), then use it in listTasks and add a search input labelled "Search" to App.tsx (step 2).
```

### Review checklist

- [ ] `git diff --stat` after step 1 shows only test files.
- [ ] After step 2, `git diff` on the test files is empty.
- [ ] Regex characters are escaped or a plain `includes()` is used.
- [ ] The web query is URL-encoded (`encodeURIComponent` or `URLSearchParams`).

### Discussion

Agents tend to "help" by adjusting a failing assertion. The explicit instruction *do not modify any test; stop and tell me* plus reviewing `git diff` on test files is the defence. Make it a rule in `CLAUDE.md` if you have not already.

> **Career corner.** TDD with an agent is a strong interview topic. Explain the three steps and how you prevent test gaming; show the commit history of this branch (tests commit first, then implementation).

---

## Example 3 — From acceptance criteria to Gherkin to Playwright (QA track)

### Goal

Turn acceptance criteria into feature files, reuse steps, and get stable Playwright tests through playwright-bdd.

### Acceptance criteria

```text
Story: As a team member I can move tasks through the workflow and filter the board.

1. A new task starts in "todo".
2. Moving a task advances it todo → doing → done → todo.
3. Filtering by a status shows only tasks with that status.
4. Deleting a task removes it from the board.
5. A task with an empty title cannot be added; the user sees an error.
```

### Run

```text
$ git switch main && git switch -c ex3-bdd && claude
```

```text
> Write e2e/features/workflow.feature from these acceptance criteria: <paste>. One scenario per criterion, business language only, reuse the steps in e2e/steps/tasks.steps.ts where possible, and use a Scenario Outline for criterion 2. Then list the new steps you need, with their exact text. Do not write step code yet.
```

Review the feature file:

- Could a product owner read it without knowing the UI? (No "click the button with aria-label…".)
- One behaviour per scenario?
- Are the step phrases consistent with the existing ones (`I add a task "…" assigned to "…"`)?

Then:

```text
> Implement the new steps in e2e/steps/ following the existing file: getByRole/getByLabel locators only, unique titles per run, no waitForTimeout. Run npm run e2e and fix failures without changing the feature file.
```

### What good step definitions look like

```ts
When('I move the task {string} to the next status', async ({ page }, title: string) => {
  await page.getByRole('button', { name: `Move ${unique(title)} to`, exact: false }).click();
});

Then('the task {string} has status {string}', async ({ page }, title: string, status: string) => {
  await expect(page.getByRole('listitem').filter({ hasText: unique(title) })).toContainText(`${status} ·`);
});
```

### Review checklist

- [ ] `npm run e2e` passes twice in a row (no state leaking between runs).
- [ ] No CSS selectors, no fixed waits.
- [ ] The empty-title scenario checks the visible error (`role="alert"`), not only that nothing was added.
- [ ] Shared steps live in one file; no duplicates with slightly different wording.

### Discussion

Gherkin works as a contract between you and the agent: you review the business language once, and the agent implements against it. `bddgen` refuses to run when a step has no definition, so missing work is visible immediately.

> **Career corner (QA).** Bring this feature file to interviews. Explain how you used the agent to propose scenarios, which ones you added yourself (negative and boundary cases), and how you kept locators stable.

---

## Example 4 — Reproduce and fix a reported bug

### Set up the bug

Introduce a realistic regression as if a teammate had merged it, including the classic mistake of "fixing" the test to match.

In `api/src/tasks.ts`, inside `list()`, change:

```ts
        (options.assignee === undefined || t.assignee === options.assignee.toLowerCase()),
```

to

```ts
        (options.assignee === undefined || t.assignee === options.assignee),
```

and in `api/test/tasks.test.ts`, in the test "filters by status and assignee", change `assignee=DANA` to `assignee=dana`.

```bash
$ git switch main && git switch -c ex4-bug && git commit -am "refactor: simplify assignee filter"
$ npm test        # still green: the test was changed with the code
```

Close your editor so you don't remember the exact lines.

### The bug report

```text
Title: Filtering by assignee misses tasks
Steps: add a task assigned to "dana", then filter with GET /api/tasks?assignee=Dana (people type names with capitals).
Expected: the task is listed (names are case-insensitive). Actual: empty list. Started after this week's release.
```

### Run

```text
$ claude
> Bug report: <paste>. First reproduce it with a failing API test. Don't fix anything yet. Tell me the test name and why it fails.
> List the likely causes with evidence from the code and git history (git log -p for the last few commits). Rank them.
> Fix the root cause. Keep the new test. Explain why the existing tests didn't catch it.
```

### What a good result looks like

- A new test creates a task for `dana` and filters with `Dana` and `DANA`; it fails before the fix.
- The agent finds the commit with `git log -p` and points at both changes: the removed `toLowerCase()` **and** the weakened test.
- The fix restores the case-insensitive comparison and the original `DANA` test.
- The explanation: the regression commit changed the test together with the code, so the suite stayed green — exactly the test-gaming pattern from the background module, done by a human this time.

### Review checklist

- [ ] The failing test was written and run **before** the fix.
- [ ] The fix is at the root cause.
- [ ] The pull request description includes a two-line root-cause note.

> **Career corner.** "Tell me about a bug you fixed recently" — use this structure: report, reproduction as a test, ranked hypotheses, root cause in history, fix, regression test. Mention that the agent did the git archaeology in seconds and you confirmed it.

---

## Example 5 — Skills and subagents

### Goal

Package two workflows you will repeat: a **skill** for adding endpoints and a **reviewer subagent**, then use them together.

### Steps

1. Create `.claude/skills/new-endpoint/SKILL.md` from How-to B7 and `.claude/agents/code-reviewer.md` from How-to B8. Commit them.
2. Use the skill:
   ```text
   $ git switch main && git switch -c ex5-stats && claude
   > /new-endpoint GET /api/stats returning { todo, doing, done, total, overdue } (overdue as defined in Example 1, or 0 if you skipped it)
   ```
   The skill's first step makes Claude ask clarifying questions. Answer them.
3. Review with the subagent:
   ```text
   > Use the code-reviewer subagent to review the changes.
   ```
4. Fix what you agree with; push back on what you don't, and say why.
5. Add a second subagent of your own — for example a **test-analyst** that reads `npm test` and `npm run e2e` output and explains failures, with only `Read`, `Grep`, `Glob` and `Bash` tools. Ask Claude to write it, then edit it:
   ```text
   > Create a project subagent in .claude/agents/test-analyst.md that runs the test commands, explains each failure with the most likely cause and file, and never edits files.
   ```

### Review checklist

- [ ] The skill's steps were followed (README updated, tests for success, validation and 404).
- [ ] The reviewer's findings are specific (file, line, suggestion), and you can say which ones you rejected.
- [ ] Both subagents have restricted tools (no `Edit`/`Write`).

### Discussion

The skill puts your team's way of working into a file; anyone (or any session) gets the same steps. The subagent keeps the review out of the main conversation's context and gives a "second pair of eyes" with a fixed checklist.

> **Career corner.** In your portfolio README, add a short "AI setup" section listing each skill and subagent, what it is for, and one thing it caught or saved.

---

## Example 6 — Hooks and exploratory testing through MCP

### Goal

Make quality automatic with hooks, then let the agent explore the running app through a real browser and write a proper bug report.

### Part 1 — hooks

1. Add the formatter and protection hooks from How-to B9; commit them.
2. Test the protection:
   ```text
   > Add a NODE_ENV=development line to .env
   ```
   The hook blocks it with your message. Try `package-lock.json` too.
3. Test the formatter: ask for a small change with deliberately bad formatting and confirm the saved file is formatted.

### Part 2 — exploratory testing

1. Connect Playwright MCP (How-to B10) and start the app in two terminals.
2. Ask for a time-boxed exploration:
   ```text
   > You are an exploratory tester. Using the Playwright browser, spend at most 15 actions on http://127.0.0.1:5173. Focus on input validation and status changes: very long titles, emoji, whitespace, rapid double clicks, filtering while adding. For each issue: steps, expected, actual, a screenshot. Don't change any code.
   ```
3. Pick the most important finding and have it written up:
   ```text
   > Write docs/bugs/BUG-001.md for the most important issue: title, severity, environment, steps to reproduce, expected, actual, evidence, suspected area of code.
   ```
4. Turn it into an automated test (Example 4 routine) or a Gherkin scenario (Example 3).

Findings you may see: titles over 120 characters are only rejected by the API (no limit in the form); a double click on "Add task" can create two tasks; whitespace-only titles show the API's error text directly.

### Review checklist

- [ ] Every reported issue is reproducible by you, by hand.
- [ ] The bug report is clear to someone who has never seen the app.
- [ ] No code was changed during exploration.

> **Career corner (QA).** Agent-driven exploration plus your judgment is a modern QA skill. Show `BUG-001.md` and the test that now guards it.

---

## Example 7 — Refactor safely behind tests (back-end track)

### Goal

Introduce a `TaskRepository` interface so the store can later move to a database, with an in-memory implementation and a JSON-file implementation. Behaviour must not change.

### Run

```text
$ git switch main && git switch -c ex7-repository && claude
```

1. Safety net first:
   ```text
   > Before any refactoring: check which TaskStore behaviours are not covered by tests (ordering, id sequence after delete, assignee normalization, limit bounds). Add characterization tests for the gaps. Don't change source files.
   ```
2. The refactor, planned:
   ```text
   > Plan: extract a TaskRepository interface from TaskStore; keep the current class as InMemoryTaskRepository; buildApp takes a repository. Existing tests must stay untouched and green. Then add a JsonFileTaskRepository that persists to a file path given in the constructor, sharing the same test suite (run the same tests against both implementations).
   ```
3. Review the plan for scope; approve; let it implement.

### Review checklist

- [ ] Characterization tests were committed before the refactor.
- [ ] Existing test files are unchanged in the refactor commit (`git diff <commit> -- api/test`).
- [ ] One shared test suite runs against both repositories (for example `describe.each`).
- [ ] The JSON repository writes atomically (temporary file + rename) and handles a missing file.
- [ ] `server.ts` still uses the in-memory store unless configured otherwise.

> **Career corner (BE).** "How do you refactor legacy code with AI help?" — tests first, then a planned, behaviour-preserving change, verified by an unchanged test suite running against both implementations.

---

## Example 8 — Claude in CI with GitHub Actions

### Goal

Get an automated first review on every pull request, and be able to ask `@claude` for help inside a pull request.

### Setup

```text
$ git switch main && claude
> /install-github-app
```

Follow the prompts: install the Claude GitHub App on your `team-tasks` repository, choose the workflows to add, and let it create the authentication secret. It opens a pull request with the workflow files; review and merge it.

### A review workflow

If you prefer to write or adjust a workflow yourself, `.github/workflows/claude-review.yml` looks like this. Use the authentication input and secret name that `/install-github-app` set up for your account type (subscription token or API key).

```yaml
name: Claude review

on:
  pull_request:
    types: [opened, synchronize]

permissions:
  contents: read
  pull-requests: write
  id-token: write

concurrency:
  group: claude-review-${{ github.event.pull_request.number }}
  cancel-in-progress: true

jobs:
  review:
    runs-on: ubuntu-latest
    timeout-minutes: 15
    steps:
      - uses: actions/checkout@v7
        with:
          fetch-depth: 1
      - uses: anthropics/claude-code-action@v1
        with:
          claude_code_oauth_token: ${{ secrets.CLAUDE_CODE_OAUTH_TOKEN }}
          prompt: |
            Review this pull request using the conventions in CLAUDE.md.
            Focus on correctness, missing tests, security and scope.
            Post specific, actionable comments; say "Looks good" if there is nothing important.
```

### Try it

1. Open a pull request from any earlier example branch (or a small new change).
2. Wait for the review comments; reply to one of them.
3. In a pull request comment, write: `@claude add a test for the case where dueDate is null` and see it push a commit to the branch.

### Review checklist

- [ ] Workflow permissions are the minimum needed; secrets are repository secrets, never in the file.
- [ ] `concurrency` and `timeout-minutes` limit cost.
- [ ] A human still approves and merges every pull request.
- [ ] Pull requests from forks: understand that secrets are not available to them by default, which is the safe behaviour.

### Discussion

Automated review catches a different set of issues than humans and arrives within minutes. It costs usage on every push, so keep the prompt focused and the concurrency limit in place.

> **Career corner.** A repository with an AI review workflow, a few reviewed pull requests and your replies shows end-to-end ownership of an AI-assisted process — very relevant for teams adopting these tools.
