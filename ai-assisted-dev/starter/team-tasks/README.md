# Team Tasks

A small task board used in the "AI-Assisted Development with Claude Code" course.

| Part | Stack | Folder |
|---|---|---|
| API | Node.js, TypeScript, Fastify, Vitest | `api/` |
| Web | React, TypeScript, Vite, Vitest | `web/` |
| End-to-end tests | Playwright, playwright-bdd (Gherkin) | `e2e/` |

## Run

```bash
npm install
npm run dev          # API on http://127.0.0.1:3000, web on http://127.0.0.1:5173
npm test             # unit tests (API + web)
npm run typecheck
npm run e2e          # end-to-end tests (starts both servers)
```

## API

| Method | Path | Body / query | Result |
|---|---|---|---|
| GET | `/api/health` | — | `{ "ok": true }` |
| GET | `/api/tasks` | `?status=todo\|doing\|done&assignee=<name>&page=1&limit=20` | `{ items, total, page, limit }` |
| POST | `/api/tasks` | `{ "title": "…", "assignee": "dana" }` | 201 + task, or 400 `{ error }` |
| PATCH | `/api/tasks/:id` | any of `title`, `status`, `assignee` | 200 + task, 400 or 404 |
| DELETE | `/api/tasks/:id` | — | 204 or 404 |

Data is kept in memory and resets when the API restarts.
