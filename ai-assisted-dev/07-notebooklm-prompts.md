# NotebookLM Prompts — AI-Assisted Development with Claude Code

Copy-paste prompts for NotebookLM Studio. Do not upload this file to NotebookLM.

**How to use**

1. Upload **`01-background.md`** as the main source. For prompts marked *+ labs*, also upload `04-examples.md`.
2. Each prompt names the sections (§) to focus on. Paste it into the output's **Customize** box in Studio and pick the settings shown.
3. If a menu looks different in your version of NotebookLM, pick the closest option.

**Shared audience line** (in every prompt): experienced back-end, front-end and full-stack developers and QA engineers who want to work effectively with an AI coding agent and show that skill in job interviews.

---

## Part 1 — Why now, how agents work, strengths and failure modes (§1–§3)

### Video Overview
Settings: **Explainer**, style **Whiteboard**.
```
Audience: experienced back-end, front-end and full-stack developers and QA engineers who want to work effectively with an AI coding agent and show that skill in job interviews.
Focus only on sections 1–3. Explain the move from autocomplete to chat assistants to coding agents and what that changes in an engineer's work. Explain the agentic loop, tools, the context window and why long sessions degrade. Then present what agents are strong at and the failure modes to watch for: hallucinated APIs and packages, test gaming, scope creep, plausible but wrong fixes, stale knowledge and prompt injection. Close with "you own every line that is merged". Draw the agentic loop as a diagram. Stay strictly within the source.
```

### Audio Overview
Settings: **Deep Dive**, **Default** length.
```
Two hosts talk to experienced developers and QA engineers, several of whom are currently job hunting, about why AI coding agents matter now. Use only sections 1–3. Cover how agents work, the context window, and each failure mode with a concrete example. Keep it practical and encouraging, without hype. Stay strictly within the source.
```

---

## Part 2 — The workflow and context engineering (§4–§6)

### Video Overview
Settings: **Explainer**, style **Classic**.
```
Audience: experienced back-end, front-end and full-stack developers and QA engineers who want to work effectively with an AI coding agent and show that skill in job interviews.
Focus only on sections 4–6. Walk through explore, plan, implement, verify, review and commit, and show how plan mode supports it. Explain the five parts of a good task with the vague versus specific example. Then context engineering: CLAUDE.md, skills, subagents, hooks, MCP and plugins, using the comparison table, and the difference between an instruction and a guarantee. Finish with permission modes, permission rules, deny-wins, and the practical rules for secrets. Stay strictly within the source.
```

### Audio Overview
Settings: **Debate**, **Default** length.
```
Two hosts debate practical choices from sections 4–6: plan first versus just start; a long CLAUDE.md versus a short one; putting a rule in CLAUDE.md versus enforcing it with a hook; a skill versus a subagent; strict permissions versus convenience. For each, one host argues each side and they end with the source's recommendation. Stay strictly within the source.
```

### Slide deck
Settings: **Presenter slides**, **Default**.
```
12 slides on sections 4–6: the six-step workflow, plan mode, anatomy of a good task, vague vs specific example, CLAUDE.md, extension layers table, instruction vs guarantee, skill vs subagent, where files live, permission modes, permission rules, secrets rules. Stay within the source.
```

---

## Part 3 — Testing, BDD, debugging and review (§7–§10) *+ labs*

### Video Overview
Settings: **Explainer**, style **Whiteboard**.
```
Audience: experienced back-end, front-end and full-stack developers and QA engineers who want to work effectively with an AI coding agent and show that skill in job interviews.
Focus on sections 7–10 of 01-background.md; use 04-examples.md for concrete illustrations. Explain TDD with an agent in three steps and how to prevent test gaming. Present what QA engineers gain: scenarios from requirements, automation, maintenance, flaky-test analysis, exploratory testing and bug reports. Explain BDD and Gherkin with the overdue-task example and how playwright-bdd runs feature files. Then the debugging routine (reproduce, hypothesize, confirm, fix, guard, record) and code review in both directions. Stay strictly within the sources.
```

### Audio Overview — QA focus
Settings: **Deep Dive**, **Longer**.
```
Two hosts speak to QA engineers. Using sections 7–9 of 01-background.md and Examples 3, 4 and 6 of 04-examples.md, explain how a tester can use a coding agent: turning acceptance criteria into Gherkin, generating and maintaining Playwright tests with stable locators, finding the cause of flaky tests, exploratory testing through a browser connected with MCP, and writing bug reports. Be clear about what stays the tester's job. Stay strictly within the sources.
```

### Audio Overview — developer focus
Settings: **Deep Dive**, **Longer**.
```
Two hosts speak to back-end and front-end developers. Using sections 4, 7, 9 and 10 of 01-background.md and Examples 1, 2, 4 and 7 of 04-examples.md, walk through a full feature with plan mode, a test-driven change, a bug reproduced and fixed at the root cause, and a safe refactor behind characterization tests. Highlight the moments where the developer had to steer the agent. Stay strictly within the sources.
```

---

## Part 4 — CI, security, team adoption and the job search (§11–§14)

### Video Overview
Settings: **Explainer**, style **Classic**.
```
Audience: experienced back-end, front-end and full-stack developers and QA engineers who want to work effectively with an AI coding agent and show that skill in job interviews.
Focus only on sections 11–14. Explain non-interactive mode and the Claude Code GitHub Action, with the rules for agents in CI. Present the security, privacy and licensing risks table. Explain how to measure whether AI assistance is helping a team. Then the job-search part: evidence over claims, what a portfolio repository should show, three STAR stories to prepare, and the interview questions table with what a strong answer covers. Stay strictly within the source.
```

### Audio Overview — interview coaching
Settings: **Deep Dive**, **Default** length.
```
Two hosts act as interview coaches for developers and QA engineers who are job hunting. Using section 14 (and examples from sections 3, 7 and 9), they practise answering each interview question in the table, giving one weak and one strong answer each time, and explain what made the strong one better. End with how to build a small portfolio repository in a week. Stay strictly within the source.
```

---

## Course-wide outputs

### Quiz
Settings: **More** questions, **Medium**.
```
Create a quiz from 01-background.md for developers and QA engineers. Mix concept questions with "what would you do" scenarios: the agent edits a test to make it pass; a long session starts forgetting rules; a package name you don't recognize; a rule that must always be enforced; reviewing a large diff; a flaky end-to-end test; a bug report you need to reproduce; an interviewer asks how you use AI tools. Each explanation should name the concept from the source.
```

### Flashcards
Settings: **More** cards, **Medium**.
```
Flashcards from the glossary (section 15) and key facts (section 16) of 01-background.md, plus one card per row of the extension layers table and the interview questions table. Front: a term or short scenario. Back: a one-sentence answer.
```

### Mind map
```
Build the mind map around "AI-assisted development with Claude Code" with branches in this order: Why now, How agents work, Strengths and failure modes, Workflow (explore, plan, implement, verify, review, commit), Context engineering (CLAUDE.md, skills, subagents, hooks, MCP, plugins), Permissions and safety, Testing and TDD, BDD and Gherkin, Debugging, Code review, CI/CD, Security, Team adoption, Job search. Short labels, at most three levels. Use only terms from the source.
```

### Infographic
Settings: **Portrait**, **Detailed**.
```
One-page infographic "Working with a coding agent": the six-step workflow as a loop, the five parts of a good task, the extension layers with one line each, the top six failure modes with how to catch them, and three portfolio items to show in interviews. Stay within 01-background.md.
```

### Reports
- **Study guide** — "Study guide for 01-background.md: short-answer questions per section, two essay questions (designing an AI-assisted workflow for a team; preventing test gaming), and a glossary."
- **Briefing doc** — "Briefing for an engineering manager on adopting coding agents in a team: workflow, setup (CLAUDE.md, skills, subagents, hooks), security rules, what to measure, and risks. Stay within the source."
- **Cheat sheet** (custom report) — "One-page Claude Code cheat sheet from the source: workflow steps, task template, plan mode keys, where CLAUDE.md, skills, subagents, hooks and MCP live, permission rule examples, headless mode, and the five interview questions."
