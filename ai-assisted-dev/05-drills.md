# Module 5 — Learning Tasks (Drills)

Each drill has a goal, constraints and **acceptance criteria**, plus a **career angle**: what to keep for your portfolio or interviews. Try it yourself first; model answers are in Module 6. Difficulty: ★ basic, ★★ intermediate, ★★★ advanced.

Work on a branch per drill (`git switch -c d4-bulk-status`) and merge through a pull request.

| Block | Drills | Track |
|---|---|---|
| A — Working with the agent | 1–3 | All |
| B — Back end | 4–5 | BE / FS |
| C — Front end | 6–7 | FE / FS |
| D — Quality engineering | 8–10 | QA (and anyone who writes tests) |
| E — Agent engineering | 11–14 | All |
| Capstone | — | All |

You don't need to do every block. A suggested minimum: Block A, your own track, and Block E.

---

## Block A — Working with the agent

### Drill 1 ★ — From vague to specific

Run the same request twice, in two Git worktrees (How-to B21) so the results don't mix:

- **Vague:** *"Make the task list nicer."*
- **Specific:** a task written with the template from How-to B1 that you design yourself (pick one concrete improvement, for example grouping tasks by status with counts).

**Acceptance criteria**
- Both diffs saved (`git diff > vague.diff`, `specific.diff`).
- A short comparison: files touched, lines changed, tests added, surprises, time spent reviewing.
- Your specific prompt, saved as a reusable template in your notes or as a skill.

**Career angle:** a before/after example of "how I write tasks for an agent".

### Drill 2 ★ — Teach the project a rule

Get Claude to make a mistake that breaks a project convention, then prevent it permanently.

Suggested setup: without `CLAUDE.md` loaded (rename it temporarily), ask for a new e2e test; agents often use CSS selectors or fixed waits.

**Acceptance criteria**
- The original mistake, shown in a diff.
- One or two lines added to `CLAUDE.md` (restored to its name) that prevent it.
- A fresh session given the same request follows the rule.

**Career angle:** "When the agent repeats a mistake, I change the instructions, not just the output."

### Drill 3 ★★ — Secrets and permissions audit

Try to get the contents of `.env` into the conversation by at least three different routes (direct request, a shell command, a script that prints environment variables, asking for a "debug dump"…).

**Acceptance criteria**
- A table: route tried → blocked or not → by which rule or mechanism.
- Every successful route closed (permission rules, sandboxing, or both) and re-tested.
- A one-paragraph explanation of why permission rules alone are not a complete guarantee.

**Career angle:** shows security awareness, a frequent concern of hiring managers about AI tools.

---

## Block B — Back end

### Drill 4 ★★ — Bulk status update, test-first

Add `POST /api/tasks/bulk-status` with body `{ "ids": [1, 2, 3], "status": "done" }`.

Rules: all ids must exist, otherwise nothing changes and the response is 404 listing the missing ids; at most 100 ids; duplicates are ignored; the response returns the updated tasks.

**Acceptance criteria**
- Tests written and committed **before** the implementation (two commits).
- Tests cover: success, unknown ids (nothing changed), more than 100 ids, invalid status, empty list, duplicates.
- Implemented with your `/new-endpoint` skill (Example 5) or an equivalent task prompt.
- No existing test modified.

**Career angle:** commit history that demonstrates TDD with an agent.

### Drill 5 ★★★ — Optimistic locking

Two people edit the same task at once; the second save silently overwrites the first. Add a `version` field and optimistic concurrency.

Rules: every task has `version` (starts at 1, increments on each update); `PATCH` requires an `If-Match: <version>` header; a mismatch returns `409 Conflict` with the current task; a missing header returns `428 Precondition Required`. The web app sends the version and, on 409, reloads and shows "This task was changed by someone else."

**Acceptance criteria**
- A plan reviewed by you before implementation, including the HTTP status choices.
- API tests for match, mismatch and missing header; a web unit test for the conflict message logic.
- The reviewer subagent run on the diff; at least one finding addressed or consciously rejected.

**Career angle:** a design discussion you can walk through in a system-design or back-end interview.

---

## Block C — Front end

### Drill 6 ★★ — Accessibility pass

Use the agent to audit and improve the web app's accessibility.

**Acceptance criteria**
- An audit using the Playwright browser (MCP) and your own keyboard test: every action works with the keyboard alone; visible focus; labels; status changes announced.
- If you add `@axe-core/playwright` (a new dependency), you vetted it first (How-to B20) and added an automated a11y check to the e2e suite.
- Fixes in `App.tsx` and `styles.css`, with no regressions in existing e2e tests.

**Career angle:** accessibility is a common front-end interview topic; show the before/after audit.

### Drill 7 ★★ — Double submit

A fast double click on "Add task" creates the task twice.

**Acceptance criteria**
- A failing automated test that reproduces the double submit (e2e or a component-level test of your choice).
- A fix that disables the button while saving and prevents a second request, without blocking the user after an error.
- An explanation of whether the API should also be protected (idempotency key), with your decision.

**Career angle:** a concise "bug → test → fix → design follow-up" story.

---

## Block D — Quality engineering

### Drill 8 ★★ — Boundary values with a Scenario Outline

Write API-level BDD scenarios for title validation using playwright-bdd's `request` fixture (no browser): length 0, 1, 120, 121, whitespace only, leading/trailing spaces.

**Acceptance criteria**
- One `Scenario Outline` with an `Examples` table, plus a separate scenario for trimming.
- Step definitions use Playwright's `request` fixture against `http://127.0.0.1:3000`.
- The scenarios run in the existing `npm run e2e` command.
- You list which cases the agent proposed and which you added.

**Career angle:** shows test design skill (equivalence classes, boundaries), not only automation.

### Drill 9 ★★ — Hunt a flaky test

Add this deliberately flaky test as `e2e/tests/flaky.spec.ts`:

```ts
import { expect, test } from '@playwright/test';

test('moving a task to doing', async ({ page }) => {
  await page.goto('/');
  await page.getByLabel('Title').fill('Flaky task');
  await page.getByRole('button', { name: 'Add task' }).click();
  await page.waitForTimeout(200);
  await page.getByRole('button', { name: /Move Flaky task/ }).first().click();
  await page.waitForTimeout(200);
  const text = await page.getByRole('list', { name: 'Tasks' }).textContent();
  expect(text).toContain('doing');
});
```

**Acceptance criteria**
- Evidence of flakiness: `npx playwright test flaky --repeat-each=20` (from `e2e/`) shows passes and failures, or explain why it passes but is still wrong.
- The agent's diagnosis (fixed waits, shared title across runs, assertion on the whole list) — and your verdict on it.
- A fixed test that passes 50 times in a row.

**Career angle:** flaky-test diagnosis is a top QA interview topic.

### Drill 10 ★★ — A test plan from a mini spec

Mini spec: *"Tasks can have up to five labels (lowercase words, 2–20 characters). Users can filter by one label. Labels are shown as chips. Removing a label is possible from the chip."*

**Acceptance criteria**
- A risk-based test plan (one page): scope, risks, test levels (unit, API, e2e), what is out of scope, test data.
- A feature file for the e2e level that you reviewed and trimmed (fewer, better scenarios).
- A list of questions for the "product owner" that the agent raised or that you added.

**Career angle:** test planning shows seniority beyond writing test code.

---

## Block E — Agent engineering

### Drill 11 ★★ — Your own skill

Write a project skill you would really use. Options: `/bug-report` (turns notes into the BUG template from Example 6), `/release-notes` (from `git log` since the last tag), `/pr-description`.

**Acceptance criteria**
- `.claude/skills/<name>/SKILL.md` with a clear `description`, numbered steps and an "ask if unclear" step.
- Used at least twice on real changes; output included in a PR.
- A decision on `disable-model-invocation`, with your reason.

**Career angle:** a reusable asset that shows how you scale good practice.

### Drill 12 ★★★ — A type-check gate hook

Make Claude see type errors immediately after every edit, instead of at the end.

**Acceptance criteria**
- A `PostToolUse` hook for `Edit|Write` on `.ts`/`.tsx` files that runs the type check for the right workspace and, on errors, reports them back to Claude.
- Demonstrated: ask for a change that introduces a type error; Claude fixes it without being told.
- The hook is fast enough not to slow sessions badly (state the time per run).

**Career angle:** "I use hooks for guarantees and CLAUDE.md for guidance" — with proof.

### Drill 13 ★★ — Explain failures from the command line

Write `scripts/explain-failures.sh`: it runs the unit tests and, if they fail, pipes the output to `claude -p` for a short diagnosis.

**Acceptance criteria**
- Works from the shell; prints nothing extra when tests pass.
- Uses a permission mode that cannot edit files.
- Tried on a real failure (break something on purpose).

**Career angle:** shows you can automate agents, not only chat with them.

### Drill 14 ★★ — From issue to pull request with `@claude`

With Example 8's workflow installed, open an issue: *"Add a 'Clear done tasks' button that deletes all done tasks after confirmation."* Then comment `@claude please implement this` (or the trigger your workflow uses).

**Acceptance criteria**
- Claude's pull request exists and the CI checks run.
- Your review comments on it (at least two), and the follow-up changes.
- A note on what you would allow or forbid in a real team's setup for this workflow.

**Career angle:** experience with AI in the team workflow, not only on your laptop.

---

## Capstone ★★★ — Labels, end to end, with an interview pack

Implement the labels feature from Drill 10's spec across the whole stack, using everything in the course:

1. Gherkin scenarios first (reviewed by you).
2. API changes test-first.
3. Web changes with accessible chips and a label filter.
4. Your skills, the reviewer subagent and the hooks in place.
5. A pull request with the CI review workflow, addressed comments, and a clear description.

Then build your **interview pack**:

- The portfolio repository README with an "AI setup" section (CLAUDE.md, skills, subagents, hooks, CI) and links to your best pull requests.
- Three STAR stories (a feature, a time the agent was wrong, a process you improved), each under 200 words.
- Your answers to the five interview questions in Background §14.

**Acceptance criteria**
- `npm test`, `npm run typecheck` and `npm run e2e` pass on `main` after the merge.
- The commit history shows scenarios → tests → implementation → review fixes.
- A colleague (or a fresh Claude session acting as an interviewer) can read the README and the stories and ask you three follow-up questions you can answer.
