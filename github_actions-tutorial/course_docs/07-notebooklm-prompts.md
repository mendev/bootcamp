# NotebookLM Prompts — GitHub Actions for CI/CD Crash Course

Copy-paste prompts for NotebookLM Studio. Do not upload this file to NotebookLM.

**How to use**

1. Upload **`01-background.md`** as the main source. Optionally also upload `03-how-tos.md` and `04-examples.md` (only for the prompts marked *+ labs*).
2. NotebookLM can't select part of a source, so each prompt below names the sections (§) to focus on. Paste it into the output's **Customize** (pencil) box in Studio and pick the settings shown.
3. Option names follow NotebookLM's current Studio. If a menu looks different, pick the closest match.

**Shared audience line.** Every prompt includes it: an engineer who knows Git, Docker and basic CI, learning GitHub Actions for CI and CD.

---

## Part 1 — Foundations (§1–§5)

### Video Overview
Settings: **Explainer**, style **Whiteboard**, English.
```
Audience: an engineer who knows Git, Docker and basic CI, learning GitHub Actions for CI and CD.
Focus only on sections 1–5 of the source. Explain CI vs continuous delivery vs continuous deployment, then what GitHub Actions is, and the building blocks: events, workflows, jobs, steps, actions and runners. Show how a push event becomes a workflow run with parallel jobs on fresh runners, and how needs creates a dependency graph.
Then the workflow language: contexts and expressions, the environment files (GITHUB_OUTPUT, GITHUB_ENV, GITHUB_STEP_SUMMARY), matrix builds, concurrency, and parallel steps inside a job. Finish with the table of how data moves: outputs vs artifacts vs cache.
Draw the hierarchy event → workflow → jobs → steps as a diagram. Stay strictly within the source.
```

### Audio Overview
Settings: **Deep Dive**, **Default** length.
```
Two hosts explain GitHub Actions basics to an engineer who knows Git, Docker and basic CI.
Use only sections 1–5. Cover the CI/CD vocabulary, the building blocks, triggers (push, pull_request, workflow_dispatch, schedule, workflow_call, workflow_run), expressions and contexts, matrix, concurrency and the difference between outputs, artifacts and cache.
Use one running example: a pull request in a monorepo with a Python API and a TypeScript web app. Point out two common beginner mistakes from the source. Stay strictly within the source.
```

### Slide deck
Settings: **Presenter slides**, **Short**.
```
10 slides for a 20-minute talk based on sections 1–5: CI/CD terms, what GitHub Actions is, the six building blocks, triggers table, a minimal workflow, expressions and contexts, matrix, concurrency, outputs vs artifacts vs cache, summary.
One idea per slide, short YAML snippets where the source has them, details in speaker notes. Stay within the source.
```

---

## Part 2 — Secrets, identity, environments and reuse (§6–§8)

### Video Overview
Settings: **Explainer**, style **Classic**.
```
Audience: an engineer who knows Git, Docker and basic CI, learning GitHub Actions for CI and CD.
Focus only on sections 6–8. Explain variables vs secrets, the GITHUB_TOKEN and least-privilege permissions, and why OIDC replaces long-lived cloud keys: the job requests a signed token, the cloud checks the issuer, audience and the sub claim, and returns short-lived credentials. Show how binding the sub claim to an environment (repo:owner/repo:environment:production) ties cloud access to approvals.
Then environments: required reviewers, branch and tag policies, environment secrets, deployment history.
Finish with reuse: reusable workflows vs composite actions vs JavaScript and Docker actions, with the comparison table. Diagram the OIDC token exchange. Stay strictly within the source.
```

### Audio Overview
Settings: **Debate**, **Default** length.
```
Two hosts debate design choices from sections 6–8 for an engineer learning GitHub Actions: static cloud keys vs OIDC, repository secrets vs environment secrets, reusable workflows vs composite actions, and default token permissions read vs write.
For each, one host argues the convenient option and the other the safer or more maintainable one, then they agree on the source's recommendation. Stay strictly within the source.
```

### Slide deck
Settings: **Presenter slides**, **Short**.
```
8–10 slides on sections 6–8: vars and secrets, GITHUB_TOKEN permissions, OIDC flow diagram, sub claim examples, environments and protection rules, reusable workflows, composite actions, custom actions, choosing between them, summary. Speaker notes hold the details. Stay within the source.
```

---

## Part 3 — Runners and security (§9–§11)

### Video Overview
Settings: **Explainer**, style **Whiteboard**.
```
Audience: an engineer who knows Git, Docker and basic CI, learning GitHub Actions for CI and CD.
Focus only on sections 9–11. Explain GitHub-hosted, larger and ARM runners, self-hosted and ephemeral runners, Actions Runner Controller on Kubernetes (controller, scale sets, runs-on by scale-set name), and how pricing works in 2026.
Then pipeline security as an attacker would see it: unpinned actions and the 2025 tj-actions incident, SHA pinning and lockfiles, script injection through expressions and the env-variable fix, pwn requests with pull_request_target, self-hosted runners on public repositories, and the 2026 platform changes (checkout safer defaults, pull_request_target blocked by default, workflow execution protections).
Finish with supply chain security: SBOMs, provenance, SLSA and artifact attestations. Show a timeline of the 2025–2026 security changes. Stay strictly within the source.
```

### Audio Overview
Settings: **Critique**, **Longer**.
```
Two hosts review a fictional team's GitHub Actions setup against sections 9–11 of the source. The team pins actions by tag, uses pull_request_target to test fork PRs, interpolates PR titles into shell scripts, runs a self-hosted runner on a public repository and has no attestations.
For each problem, explain the attack, then the fix the source recommends, including 2026 platform changes. Stay strictly within the source.
```

### Slide deck
Settings: **Presenter slides**, **Default**.
```
12 slides on sections 9–11: runner types, choosing a runner, ARC architecture, cost basics, threat model of a pipeline, pinning and lockfiles, script injection (vulnerable vs fixed), pwn requests, self-hosted runner risks, 2026 hardening timeline, SBOM/provenance/attestations, summary checklist. Stay within the source.
```

---

## Part 4 — Continuous delivery patterns (§12–§14) *+ labs*

### Video Overview
Settings: **Explainer**, style **Classic**.
```
Audience: an engineer who knows Git, Docker and basic CI, learning GitHub Actions for CI and CD.
Focus on sections 12–14 of 01-background.md; use 04-examples.md only for concrete illustrations. Present the reference pipeline: build once, test, publish an image by digest, attest it, deploy to staging automatically, then promote the same digest to production after approval.
Compare push-based CD (the workflow deploys: ECS via OIDC, Kubernetes via a runner inside the cluster) with pull-based GitOps (CI updates manifests, Argo CD syncs). Explain deployment strategies, release automation with release-please and Conventional Commits, and monorepo path filtering.
Finish with observability and debugging, and how GitHub Actions compares with GitLab CI and Jenkins. Diagram the staging → production flow. Stay strictly within the sources.
```

### Audio Overview
Settings: **Deep Dive**, **Longer**.
```
Two hosts walk through the life of one commit in the gha-lab monorepo, from pull request to production, using sections 12–14 of 01-background.md and the examples file.
Cover CI and the CI gate, the reusable image build, attestations, staging deployment to ECS, the release PR, the approval for production, and the GitOps path with Argo CD. Explain why the same digest is deployed everywhere and why GITHUB_TOKEN-created events don't trigger new workflows. Stay strictly within the sources.
```

### Slide deck
Settings: **Presenter slides**, **Default**.
```
12 slides: reference pipeline, build once deploy many, deploy targets overview, OIDC to AWS ECS, push to Kubernetes with ARC, GitOps with Argo CD, push vs pull comparison table, deployment strategies, release-please flow, monorepo tips, debugging toolbox, comparison with other CI systems. Stay within the sources.
```

---

## Course-wide outputs (all sources)

### Video Overview — full course
Settings: **Explainer**, style **Classic**, longest available.
```
Audience: an engineer who knows Git, Docker and basic CI, learning GitHub Actions for CI and CD.
Give a complete crash course from 01-background.md: building blocks, workflow language, data flow, secrets and OIDC, environments, reuse, runners, security, supply chain, CD patterns, observability, best practices. End with the source's key facts list as a recap. Stay strictly within the source.
```

### Audio Overview — exam prep
Settings: **Brief**.
```
A fast review for an engineer about to start the hands-on labs: the 20 key facts from section 17 of 01-background.md, each explained in one or two sentences with a practical example. Stay strictly within the source.
```

### Quiz
Settings: **More** questions, **Hard**.
```
Create a quiz for an engineer learning GitHub Actions for CI and CD from 01-background.md. Mix concept questions and "what happens if…" scenario questions about: triggers, needs and if conditions, outputs vs artifacts vs cache, matrix and concurrency, GITHUB_TOKEN permissions, OIDC sub claims, environment protection rules, reusable workflows vs composite actions, runners and ARC, script injection, pull_request_target, pinning and lockfiles, attestations, push vs pull CD, release-please.
Each answer explanation should cite the relevant concept from the source.
```

### Flashcards
Settings: **More** cards, **Medium**.
```
Flashcards from the glossary (section 16) and key facts (section 17) of 01-background.md, plus one card per row of the comparison tables. Front: a term or a short scenario. Back: a one-sentence answer.
```

### Mind map
```
Build the mind map around "GitHub Actions for CI/CD" with branches: building blocks, workflow language, data flow, identity and secrets, environments, reuse, runners, security, supply chain, CD patterns, operations.
```

### Infographic
Settings: **Portrait**, **Detailed**.
```
One-page infographic "From commit to production with GitHub Actions": the reference pipeline as a flow (PR → CI gate → build image → attest → staging → approval → production), with callouts for OIDC, least-privilege permissions, SHA pinning, and push vs GitOps deployment. Stay within 01-background.md.
```

### Reports
- **Study guide** — "Study guide for 01-background.md: short-answer questions per section, an essay question on securing a CI/CD pipeline, and a glossary."
- **Briefing doc** — "Briefing for a team lead deciding how to adopt GitHub Actions for CI/CD in 2026: recommended defaults, security changes with dates, runner and cost choices, and CD patterns. Stay within the source."
- **Cheat sheet** (custom report) — "A one-page cheat sheet of workflow syntax: triggers, job keys, step keys, expressions and functions, environment files, permissions scopes, with tiny examples from the source."

---

## Tips

- If an output drifts beyond the source, add *"Do not add information that is not in the source."* at the end of the prompt.
- Re-generate the security parts (§10) if you re-upload a newer background file: the 2026 dates there are the most time-sensitive content in the course.
