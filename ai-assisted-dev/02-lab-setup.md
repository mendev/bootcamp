# Module 2 — Lab Setup

You set up Claude Code, Node.js and the course's sample application, **Team Tasks**: a small task board with a TypeScript API, a React web app and end-to-end tests. Everything runs on your own computer. There are no cloud costs; Claude Code uses your Claude account.

| Part | Stack | Folder |
|---|---|---|
| API | Node.js, TypeScript, Fastify, Vitest | `api/` |
| Web | React, TypeScript, Vite, Vitest | `web/` |
| End-to-end tests | Playwright, playwright-bdd (Gherkin) | `e2e/` |

---

## 2.1 Supported computers

| Operating system | Notes |
|---|---|
| macOS 13 or later (Apple Silicon or Intel) | Terminal or iTerm |
| Windows 10 (1809+) or 11 | **Recommended: WSL 2 with Ubuntu.** Claude Code also runs natively in PowerShell, but this course's commands are written for a Bash shell, and sandboxing is only available in WSL 2 |
| Linux (Ubuntu 20.04+, Debian 10+, others) | Any terminal |

Windows users: install WSL 2 once from an administrator PowerShell with `wsl --install`, restart, open **Ubuntu** from the Start menu, and do **everything in this course inside that Ubuntu terminal**, with the project in your Linux home folder (for example `~/projects/team-tasks`), not under `/mnt/c/`.

---

## 2.2 Tools

| Tool | Why | Check |
|---|---|---|
| Git | Version control; the agent commits for you | `git --version` |
| Node.js 24 LTS and npm | Runs the sample app | `node -v` → `v24.x` |
| GitHub CLI (`gh`) | Pull requests and the GitHub Actions example | `gh --version` |
| An editor | Reading diffs (VS Code, a JetBrains IDE or any other) | — |
| Claude Code | The coding agent | `claude --version` |

### macOS

```bash
brew install git gh node@24
echo 'export PATH="/opt/homebrew/opt/node@24/bin:$PATH"' >> ~/.zshrc && source ~/.zshrc
```

### Ubuntu / Debian / WSL

```bash
sudo apt update && sudo apt install -y git curl unzip
# Node.js 24 via nvm (no sudo needed for npm afterwards)
curl -fsSL https://raw.githubusercontent.com/nvm-sh/nvm/master/install.sh | bash
source ~/.bashrc
nvm install 24 && nvm alias default 24
# GitHub CLI: follow https://github.com/cli/cli/blob/trunk/docs/install_linux.md
```

### Claude Code

macOS, Linux and WSL:

```bash
curl -fsSL https://claude.ai/install.sh | bash
claude --version
```

Alternatives: `brew install --cask claude-code` on macOS; on native Windows, `irm https://claude.ai/install.ps1 | iex` in PowerShell. The native installer keeps Claude Code updated in the background.

First start and login:

```bash
claude
```

Follow the browser login with your Claude account. Type `/status` to see the account and model, then `/exit` (or `Ctrl+D`) to quit.

> **Usage limits.** Claude subscriptions include Claude Code usage with limits that reset over time. The course is designed to fit a standard paid plan when you keep sessions focused (`/clear` between tasks). If you hit a limit, continue after it resets.

### GitHub

```bash
gh auth login           # choose GitHub.com, HTTPS, log in with a browser
git config --global user.name  "Your Name"
git config --global user.email "you@example.com"
```

---

## 2.3 Get the sample application

The course folder contains the starter code in `starter/team-tasks/`. Copy it to your working area and make it a Git repository:

```bash
mkdir -p ~/projects
cp -r <path-to-this-course>/starter/team-tasks ~/projects/team-tasks
cd ~/projects/team-tasks
git init
git add .
git commit -m "chore: starter project"
```

Create a **public** GitHub repository from it. It becomes your portfolio repository for this course:

```bash
gh repo create team-tasks --public --source . --push
```

> **Career corner.** Name the repository something you are happy to show an interviewer, and write a one-paragraph description on GitHub: "Task board used to practise AI-assisted development: CLAUDE.md, skills, subagents, hooks, BDD with Playwright, Claude in CI."

---

## 2.4 Install dependencies

The `package.json` files contain the scripts but not the dependencies, so you install current versions:

```bash
cd ~/projects/team-tasks

# API
npm install -w api fastify
npm install -D -w api typescript tsx vitest @types/node

# Web
npm install -w web react react-dom
npm install -D -w web vite @vitejs/plugin-react typescript vitest @types/react @types/react-dom

# End-to-end tests
npm install -D -w e2e @playwright/test playwright-bdd typescript
npm exec -w e2e -- playwright install --with-deps chromium

git add . && git commit -m "chore: install dependencies"
```

`--with-deps` installs the browser's system libraries on Linux and WSL (it asks for your password). On macOS it is not needed but harmless.

---

## 2.5 Secrets file

The app reads nothing secret, but the course practises keeping secrets away from the agent:

```bash
cp .env.example .env
```

`.env` is in `.gitignore`. How-to B5 adds a rule so Claude Code cannot read it.

---

## 2.6 Smoke test

```bash
npm test              # API and web unit tests: all pass
npm run typecheck     # no errors
npm run e2e           # starts the API and web app, runs 2 end-to-end tests
```

Run the app and open it in a browser (two terminals are easiest):

```bash
npm run dev -w api    # terminal 1: http://127.0.0.1:3000/api/health → {"ok":true}
npm run dev -w web    # terminal 2: http://127.0.0.1:5173
```

You should see three seeded tasks, a form to add tasks, a filter, and a progress line. Stop both with `Ctrl+C`.

Finally, Claude Code:

```bash
cd ~/projects/team-tasks
claude -p "List the npm scripts in the root package.json and say in one sentence what this project is."
```

It should answer without changing anything. If all of this works, you are ready.

---

## 2.7 If something fails

| Symptom | Fix |
|---|---|
| `claude: command not found` | Open a new terminal; the installer adds `~/.local/bin` to your PATH. Check with `echo $PATH` |
| `npm install` fails with permission errors on Linux | You installed Node with `sudo apt`; use nvm as shown |
| Playwright: "Executable doesn't exist" | `npm exec -w e2e -- playwright install --with-deps chromium` |
| `npm run e2e` times out waiting for the server | Port 3000 or 5173 is in use; stop other dev servers or run `lsof -i :5173` |
| `bddgen` reports missing steps | A feature file step has no matching step definition in `e2e/steps/` |
| WSL: very slow file access | The project is under `/mnt/c/`; move it to `~/projects` |

---

## 2.8 Versions used in this course

| Component | Version | Checked |
|---|---|---|
| Claude Code | 2.1.x (auto-updates) | December 2026 |
| Node.js | 24 LTS | December 2026 |
| Fastify | 5.x | December 2026 |
| React | 19.x | December 2026 |
| Vite / Vitest | current majors at install time | December 2026 |
| Playwright | 1.5x | December 2026 |
| playwright-bdd | 9.x | December 2026 |

You install current versions with `npm install`, so small differences from the course text are expected. If a library's API changed, that is a good first task for the agent: *"The build fails after installing; read the error and the library's changelog and fix it."*
