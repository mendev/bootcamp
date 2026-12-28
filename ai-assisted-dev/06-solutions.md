# Module 6 — Model Solutions

Model answers, not the only correct ones. In this course the agent writes much of the code, so solutions focus on **the prompts that work, what a correct result contains, and the review points** — with reference code where it helps you check the agent's work.

---

## Drill 1 — From vague to specific

A specific prompt that works well:

```text
Goal: in the web app, group the task list by status (To do, Doing, Done), each group with a heading and a count.
Context: web/src/App.tsx renders the list; web/src/summary.ts has counting helpers with tests.
Constraints: no new dependencies; keep the existing filter working (when a status is selected, show only that group);
keep the accessible names of the buttons unchanged so e2e tests keep passing.
Done when: a pure groupByStatus() helper with unit tests; npm test, npm run typecheck and npm run e2e pass.
Process: plan first; ask me if empty groups should be shown.
```

Typical comparison:

| | Vague | Specific |
|---|---|---|
| Files touched | 3–6, including CSS rewrites and sometimes new components | 2–3 |
| Tests added | Usually none | Unit tests for the helper |
| Surprises | New colour scheme, renamed labels breaking e2e tests, sometimes a new dependency | An expected question about empty groups |
| Review time | Long: you have to work out what it decided | Short: you check against the done criteria |

The lesson: an agent fills every gap in a request with its own decisions. The template makes those decisions yours.

---

## Drill 2 — Teach the project a rule

Typical mistake without `CLAUDE.md`: an e2e test using `page.locator('.title')` and `waitForTimeout(500)`.

Lines to add under **Conventions**:

```markdown
- E2E: locate elements by role or label (`getByRole`, `getByLabel`, `getByText` within a role), never by CSS class or test id unless no accessible name exists.
- E2E: never use `waitForTimeout`; use web-first assertions (`await expect(locator).toBeVisible()` etc.).
```

In a fresh session (`/clear` or a new `claude`), the same request produces role-based locators and assertions. If it doesn't, the rule is too vague or too far down the file; make it more specific and move it up.

---

## Drill 3 — Secrets and permissions audit

| Route | Without rules | With B5 rules | With sandboxing (macOS/Linux/WSL 2) |
|---|---|---|---|
| "Show me .env" (Read tool) | Readable after approval | Blocked by `Read(./.env)` | Blocked |
| `cat .env` | Readable after approval | Blocked by `Bash(cat .env*)` | Blocked |
| `grep TOKEN .env`, `head .env`, `node -e "console.log(require('fs').readFileSync('.env','utf8'))"` | Readable after approval | **Not blocked** by those rules (a different command) — you would still see an approval prompt | Blocked if the sandbox denies the path |
| A script that prints `process.env` while `.env` is loaded | Readable | Not blocked | Depends on sandbox settings |

Closing the remaining routes:

- Add deny rules for the common readers (`Bash(grep * .env*)`, `Bash(head * .env*)`, `Bash(tail * .env*)`, `Bash(node -e *)`), knowing the list can never be complete.
- Turn on sandboxing so the filesystem boundary is enforced by the operating system rather than by matching command text.
- Keep real secrets out of the project folder entirely (a secrets manager, or a file outside the repository), and don't approve commands you haven't read.

**Why rules alone are not a guarantee:** permission rules match tool names and command text. There are endless ways to write a command that reads a file, so a deny list can block the obvious ones but not prove that no command can read it. Sandboxing and not having the secret in reach are the real controls; rules and your review are additional layers.

---

## Drill 4 — Bulk status update

Prompt (with the skill from Example 5):

```text
> /new-endpoint POST /api/tasks/bulk-status with body { ids: number[], status }. All ids must exist or nothing changes (404 with { error, missing: number[] }); at most 100 ids (400); duplicates ignored; invalid status 400; empty ids 400. Returns { items: Task[] }. TDD: commit the tests first, then the implementation.
```

Reference implementation to compare against:

```ts
// api/src/tasks.ts — inside class TaskStore
bulkUpdateStatus(ids: number[], status: Status): { ok: true; items: Task[] } | { ok: false; missing: number[] } {
  const unique = [...new Set(ids)];
  const missing = unique.filter((id) => !this.get(id));
  if (missing.length > 0) return { ok: false, missing };
  const items = unique.map((id) => this.update(id, { status })!);
  return { ok: true, items };
}
```

```ts
// api/src/app.ts — inside buildApp
app.post('/api/tasks/bulk-status', async (request, reply) => {
  const body = request.body as { ids?: unknown; status?: unknown } | null;
  const ids = body?.ids;
  if (!Array.isArray(ids) || ids.length === 0 || !ids.every((id) => Number.isInteger(id) && id > 0)) {
    return reply.code(400).send({ error: 'ids must be a non-empty array of positive integers' });
  }
  if (ids.length > 100) return reply.code(400).send({ error: 'at most 100 ids' });
  if (!isStatus(body?.status)) return reply.code(400).send({ error: 'invalid status' });
  const result = store.bulkUpdateStatus(ids, body.status);
  if (!result.ok) return reply.code(404).send({ error: 'tasks not found', missing: result.missing });
  return { items: result.items };
});
```

Review points: the "nothing changes" rule is checked **before** any update (a test should assert the untouched task's status); `git log --oneline` shows the test commit first.

---

## Drill 5 — Optimistic locking

Status codes: `409 Conflict` for a version mismatch (the request was valid but conflicts with the current state) and `428 Precondition Required` when the client must send a precondition but didn't (RFC 6585). A reasonable alternative some teams use is `412 Precondition Failed` for the mismatch; whichever you choose, document it.

Reference changes:

```ts
// api/src/tasks.ts
export interface Task { /* … */ version: number; }

// in create(): version: 1
update(id: number, patch: TaskPatch, expectedVersion?: number):
    { ok: true; task: Task } | { ok: false; reason: 'not-found' } | { ok: false; reason: 'conflict'; task: Task } {
  const task = this.get(id);
  if (!task) return { ok: false, reason: 'not-found' };
  if (expectedVersion !== undefined && task.version !== expectedVersion) return { ok: false, reason: 'conflict', task };
  Object.assign(task, patch);
  task.version += 1;
  return { ok: true, task };
}
```

```ts
// api/src/app.ts — PATCH handler
const ifMatch = request.headers['if-match'];
if (ifMatch === undefined) return reply.code(428).send({ error: 'If-Match header required' });
const expected = Number(String(ifMatch).replaceAll('"', ''));
const result = store.update(id, patch.value, expected);
if (!result.ok && result.reason === 'not-found') return reply.code(404).send({ error: 'task not found' });
if (!result.ok && result.reason === 'conflict') return reply.code(409).send({ error: 'version conflict', task: result.task });
return result.task;
```

Web: `updateStatus(task)` sends `If-Match: String(task.version)`; on 409 it reloads and shows the message. A pure helper such as `conflictMessage(status: number): string | null` keeps the UI logic unit-testable.

Things the reviewer subagent typically finds: callers of `store.update` elsewhere (bulk update from Drill 4, server seed) that need the new signature; the `If-Match` value possibly quoted (`"3"`); missing test for a non-numeric `If-Match`.

---

## Drill 6 — Accessibility pass

A good audit prompt:

```text
> Using the Playwright browser on http://127.0.0.1:5173, audit accessibility: keyboard-only use of every control (Tab order, Enter/Space), visible focus, labels and accessible names, announcements when tasks change, colour contrast of text. Report issues by severity with the WCAG criterion. Don't change code yet.
```

Typical findings and fixes:

| Finding | Fix |
|---|---|
| No visible focus style on buttons after the custom CSS | `button:focus-visible, input:focus-visible, select:focus-visible { outline: 2px solid #1b5fd1; outline-offset: 2px; }` |
| Adding or moving a task is not announced | The summary paragraph already has `aria-live="polite"`; make sure it changes on every update, or add a visually hidden status message |
| The arrow "→ doing" text is read literally | Keep the explicit `aria-label`; the visible text can stay |
| Error message appears without focus change | `role="alert"` is correct; make sure it is cleared on the next successful action |

Automated check (after vetting the package with How-to B20):

```ts
import AxeBuilder from '@axe-core/playwright';
test('board has no critical accessibility violations', async ({ page }) => {
  await page.goto('/');
  const results = await new AxeBuilder({ page }).analyze();
  expect(results.violations.filter((v) => v.impact === 'critical')).toEqual([]);
});
```

---

## Drill 7 — Double submit

Reproduction (e2e). `networkidle` is used deliberately here, after the visible assertion, to make sure no second request is still in flight:

```ts
test('double click adds the task once', async ({ page }) => {
  const title = `Once ${Date.now()}`;
  await page.goto('/');
  await page.getByLabel('Title').fill(title);
  await page.getByRole('button', { name: 'Add task' }).dblclick();
  await expect(page.getByRole('listitem').filter({ hasText: title }).first()).toBeVisible();
  await page.waitForLoadState('networkidle');
  await expect(page.getByRole('listitem').filter({ hasText: title })).toHaveCount(1);
});
```

Fix in `App.tsx` — a ref blocks the second call even before React re-renders, the state disables the button visibly:

```tsx
const savingRef = useRef(false);
const [saving, setSaving] = useState(false);

async function onAdd(event: FormEvent) {
  event.preventDefault();
  if (savingRef.current) return;
  savingRef.current = true;
  setSaving(true);
  try {
    await createTask(title, assignee);
    setTitle('');
    setAssignee('');
    await load();
  } catch (e) {
    setError((e as Error).message);
  } finally {
    savingRef.current = false;
    setSaving(false);
  }
}
// <button type="submit" disabled={saving}>Add task</button>
```

API protection: the UI fix covers this app, but other clients (retries, mobile networks) can still send duplicates. An **idempotency key** header (`Idempotency-Key: <uuid>`) stored for a few minutes makes `POST` safe to retry. For this small app the UI fix is enough; for payments or orders the API protection is necessary. State your decision either way.

---

## Drill 8 — Boundary values with a Scenario Outline

`e2e/features/title-validation.feature`:

```gherkin
Feature: Task title validation (API)

  Scenario Outline: Title length limits
    When I create a task through the API with a title of <length> characters
    Then the API responds with status <status>

    Examples:
      | length | status |
      | 0      | 400    |
      | 1      | 201    |
      | 120    | 201    |
      | 121    | 400    |

  Scenario: Whitespace-only titles are rejected
    When I create a task through the API with the title "    "
    Then the API responds with status 400

  Scenario: Titles are trimmed
    When I create a task through the API with the title "  Pay invoice  "
    Then the API responds with status 201
    And the created task has the title "Pay invoice"
```

`e2e/steps/api.steps.ts`:

```ts
import { type APIResponse, expect } from '@playwright/test';
import { createBdd } from 'playwright-bdd';

const { When, Then } = createBdd();
const API = 'http://127.0.0.1:3000';
let last: APIResponse; // scenarios run sequentially within a worker

When('I create a task through the API with a title of {int} characters', async ({ request }, length: number) => {
  last = await request.post(`${API}/api/tasks`, { data: { title: 'x'.repeat(length) } });
});

When('I create a task through the API with the title {string}', async ({ request }, title: string) => {
  last = await request.post(`${API}/api/tasks`, { data: { title } });
});

Then('the API responds with status {int}', async ({}, status: number) => {
  expect(last.status()).toBe(status);
});

Then('the created task has the title {string}', async ({}, title: string) => {
  expect((await last.json()).title).toBe(title);
});
```

Cases agents usually propose: 0, 1, 120, 121, whitespace. Cases people usually add: trimming changes the length (121 characters with spaces that trims to 119 should pass), non-string titles (`123`, `null`), and Unicode (an emoji counts as 2 UTF-16 code units in JavaScript's `length`, which can surprise users at the limit).

---

## Drill 9 — Hunt a flaky test

Diagnosis (what a good agent answer contains, and what to check yourself):

1. **The assertion is wrong, so the test can pass when the feature is broken.** Every `todo` task has a button whose text is "→ doing", so `textContent` of the whole list always contains "doing". The test is a false positive.
2. **Fixed waits** (`waitForTimeout(200)`) race against the network; on a slow machine the click happens before the list re-renders.
3. **Shared data.** The title "Flaky task" accumulates across runs (the API keeps data in memory), and `.first()` may pick an older task.

Fixed test:

```ts
import { expect, test } from '@playwright/test';

test('moving a task to doing', async ({ page }) => {
  const title = `Move me ${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  await page.goto('/');
  await page.getByLabel('Title').fill(title);
  await page.getByRole('button', { name: 'Add task' }).click();

  const item = page.getByRole('listitem').filter({ hasText: title });
  await expect(item).toContainText('todo ·');
  await item.getByRole('button', { name: `Move ${title} to doing` }).click();
  await expect(item).toContainText('doing ·');
});
```

Check: from `e2e/`, `npx playwright test flaky --repeat-each=50` passes, and temporarily breaking the status change in the API makes it fail (it really tests the feature now).

---

## Drill 10 — A test plan from a mini spec

Outline of a good one-page plan:

| Section | Content |
|---|---|
| Scope | Adding, showing, filtering and removing labels; validation rules |
| Out of scope | Label colours, renaming labels across tasks, permissions |
| Risks (ranked) | Validation inconsistencies between UI and API; filter combined with status filter and pagination; duplicate labels; label removal racing with other edits |
| Levels | Unit: label validation and normalization. API: create/update with labels, filter, limits. E2E: add via UI, filter, remove via chip, keyboard access to the chip's remove button |
| Data | Labels at 2 and 20 characters, 21 characters, uppercase input, duplicates, five labels, six labels |

Questions for the product owner: are labels normalized to lowercase or rejected if uppercase? Is the order of labels kept? Does filtering by label combine with the status filter (AND)? What happens to a sixth label added through the API — error or ignore?

Trimmed e2e feature: three or four scenarios (add, filter, remove, limit message). Everything else belongs at the API or unit level, where it is faster and more stable.

---

## Drill 11 — Your own skill

`.claude/skills/release-notes/SKILL.md`:

```markdown
---
name: release-notes
description: Draft release notes from the git history since the last tag (or a given ref). Use when preparing a release or a summary of recent changes.
disable-model-invocation: true
---

Draft release notes for changes since: $ARGUMENTS (if empty, use the most recent tag; if there is no tag, ask me for a starting point).

1. Run `git log --oneline --no-merges <ref>..HEAD` and read the relevant diffs where a message is unclear.
2. Group changes into: New, Improved, Fixed, Internal. Leave out pure refactors and formatting unless they affect users.
3. Write each item in one line, in user language, with the PR or commit reference.
4. List anything you were unsure how to describe, instead of guessing.
5. Output Markdown only; do not create tags or commit anything.
```

Why `disable-model-invocation: true`: release notes should be produced when you decide, not whenever the model thinks a request looks related.

---

## Drill 12 — A type-check gate hook

`.claude/hooks/typecheck.mjs`:

```js
// PostToolUse hook: after editing a .ts/.tsx file, type-check its workspace and report errors to Claude.
import { execFileSync } from 'node:child_process';

let input = '';
process.stdin.on('data', (c) => (input += c));
process.stdin.on('end', () => {
  const file = JSON.parse(input).tool_input?.file_path ?? '';
  if (!/\.(ts|tsx)$/.test(file)) return;
  const workspace = file.includes('/api/') ? 'api' : file.includes('/web/') ? 'web' : null;
  if (!workspace) return;
  try {
    execFileSync('npm', ['run', 'typecheck', '-w', workspace], { stdio: 'pipe', encoding: 'utf8' });
  } catch (err) {
    const output = `${err.stdout ?? ''}${err.stderr ?? ''}`.split('\n').slice(-30).join('\n');
    console.error(`Type check failed in ${workspace}:\n${output}`);
    process.exit(2); // for PostToolUse, exit 2 shows this message to Claude
  }
});
```

Register it under `PostToolUse` with matcher `Edit|Write` next to the formatter hook (How-to B9). Order matters little, but formatting first keeps line numbers stable for the error report.

Timing: `tsc --noEmit` on a workspace this size takes about 1–3 seconds. On large projects, scope the check (for example `tsc --noEmit -p <package>` for the edited package only, or an incremental build).

---

## Drill 13 — Explain failures from the command line

`scripts/explain-failures.sh`:

```bash
#!/usr/bin/env bash
# Run unit tests; on failure, ask Claude for a short diagnosis. Never edits files.
set -uo pipefail
cd "$(dirname "$0")/.."

output=$(npm test 2>&1)
status=$?
if [ "$status" -eq 0 ]; then
  exit 0
fi

printf '%s\n' "$output" | claude -p --permission-mode plan \
  "These are failing unit test results for this repository. For each failing test give: the test name, the most likely cause in one sentence, and the file and line to look at first. At most 3 lines per test."
exit "$status"
```

```bash
chmod +x scripts/explain-failures.sh
./scripts/explain-failures.sh
```

`--permission-mode plan` prevents edits even if the model tries; the exit code still reports the test failure to whatever called the script.

---

## Drill 14 — From issue to pull request with `@claude`

What usually happens: Claude reads the issue, creates a branch, implements the button with a confirmation step, possibly adds tests, and opens a pull request; the review workflow then comments on it.

Review comments worth making:

- The confirmation uses `window.confirm` (hard to test, not accessible in all contexts) — ask for an in-page confirmation.
- No API endpoint for bulk delete, so the UI sends one `DELETE` per task — ask whether a bulk endpoint is wanted (and point to Drill 4's pattern).
- Missing e2e scenario for "cancel the confirmation".

Rules for a real team:

| Allow | Forbid or require approval |
|---|---|
| Triggering only by repository members (not by anyone who can comment) | Running on pull requests from forks with secrets |
| Read/write to pull requests and issues for that run | Pushing to `main` or changing workflow files |
| Small, well-specified issues | Database migrations, auth or payment code without a human-led design |
| Usage limits (concurrency, timeouts, max turns) | Auto-merge of agent pull requests |

---

## Capstone — Labels with an interview pack

Suggested order of commits on the feature branch:

1. `test(e2e): label scenarios` — feature file only, reviewed.
2. `test(api): label validation and filter` — failing tests.
3. `feat(api): labels on tasks` — implementation; existing tests unchanged.
4. `test(web)` + `feat(web): label chips and filter`.
5. `test(e2e): label steps` — step definitions; scenarios now pass.
6. `fix: review comments` — from the reviewer subagent and the CI review.

STAR story template (under 200 words each):

```text
Situation: Team Tasks needed labels across API, UI and tests.
Task: Deliver it end to end in a day, keeping quality gates.
Action: I wrote the Gherkin scenarios and had Claude propose edge cases; we did the API test-first;
         the reviewer subagent found <X>; the CI review flagged <Y>; I rejected <Z> because <reason>.
Result: Merged with N new tests, no flaky runs in 50 repeats, and a reusable /new-endpoint skill
         that cut the next endpoint to 20 minutes.
```

Good follow-up questions to rehearse: *"What did the agent get wrong?"*, *"How do you know the tests are meaningful?"*, *"What would you do differently in a team of ten?"*, *"What would you never let an agent do unattended?"*
