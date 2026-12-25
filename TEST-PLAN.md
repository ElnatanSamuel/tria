# Tria Clean-Install & Complete Manual Test Plan

Follow top-to-bottom to do a **clean install of both the CLI and Desktop from scratch**, then manually verify **every feature, setting, and tool**.

---

## 1. Clean Uninstall / Reset (Safe — Does Not Touch Your Code Repos)

Back up anything you want to keep first, then clear Tria's local state:

```bash
# 1. Remove installed Tria CLI launcher & global npm link (if any)
rm -f ~/.local/bin/tria
npm unlink -g tria 2>/dev/null || true

# 2. Remove installed Tria Desktop app (macOS)
rm -rf "/Applications/Tria.app"

# 3. Clear Tria CLI/project config, saved API profile metadata, agents, and caches
rm -rf ~/.tria ~/.tria-cli

# 4. Clear Tria Desktop app data & localStorage (macOS)
rm -rf "$HOME/Library/Application Support/com.tria.desktop"
rm -rf "$HOME/Library/Caches/com.tria.desktop"
rm -rf "$HOME/Library/WebKit/com.tria.desktop"

# 5. Optional: remove saved Tria API keys from macOS Keychain
# Open Keychain Access.app -> search "tria" -> delete entries you want to re-test
```

*(On Linux, also remove `~/.config/com.tria.desktop` / `~/.local/share/com.tria.desktop`; on Windows, remove `%LOCALAPPDATA%\Tria`.)*

> **Verify clean state:** `command -v tria` prints nothing, and launching Desktop opens straight to the **1 / 4 Welcome** onboarding screen with no previous projects, chats, or themes.

---

## 2. Clean Build & Install from Scratch (CLI + Desktop)

Prerequisites: **Node.js 22+**, **npm**, **Git** (and **Rust / Tauri prerequisites** + **Xcode Command Line Tools** on macOS for Desktop & `TriaVoice`).

### A. Install dependencies & run automated test suites
```bash
# From repo root:
npm ci
npm test
node --test tests/unit-new-modules.test.mjs

# Desktop TypeScript check, bundle check & worker tests:
cd desktop
npm ci
npm test
cd ..
```

### B. Clean install the CLI
```bash
# Builds dist/ and installs ~/.local/bin/tria (or %LOCALAPPDATA%\Tria\bin\tria.cmd on Windows)
node install.mjs
```
Reopen your terminal (make sure `~/.local/bin` is in `PATH`), `cd` into a test git repo, and run:
```bash
tria
```

### C. Clean build & launch Desktop
```bash
# Option 1: Run Desktop in dev mode
npm --prefix desktop run dev

# Option 2: Build a packaged macOS .app (output in desktop/src-tauri/target/debug/bundle/macos/Tria.app)
npm run build
npm --prefix desktop run package -- --debug --bundles app
```
*(Drag `Tria.app` into `/Applications` if you want a permanent install.)*

---

## 3. Manual Test Checklist — Every Feature, Setting & Tool

### A. First-Run Onboarding & Demo Mode
- [ ] **Try demo → Run demo**: Approves plan, proposes disposable edit, verify & review work without using real quota.
- [ ] **1 / 4 — Pick your look**: Test themes (`Dark`, `OLED`, `Slate`, `Midnight`, `Forest`, `Warm`) and accent swatches; verify live preview.
- [ ] **2 / 4 — Role preset**: Pick `Starter / Vibecoder` (15% quota alert) or `Researcher / Scientist` (Verbose activity + Local-only ON).
- [ ] **3 / 4 — Default CLI or API**: Switch between CLI harness and API/Local model (e.g. Ollama `http://127.0.0.1:11434/v1`).
- [ ] **4 / 4 — Save defaults & restart**: Restart Desktop and confirm onboarding does not reappear and settings persisted.

### B. Providers, Auth, API Keys & Local-Only Privacy
- [ ] **CLI `/doctor`**: Checks installed CLIs (`codex`, `claude`, `gemini`, `agy`), sign-in status, and read-only sandbox probe.
- [ ] **CLI `/auth` & Desktop Settings → Providers & Auth**: Verify sign-in status, login handoff, and logout confirmation.
- [ ] **Connected Deploy Accounts (Settings → Providers & Auth)**: Verify status for `GitHub (gh)`, `Vercel`, `Supabase`, `Cloudflare (wrangler)`, `Fly.io`, and `Railway`, plus **Sign in / Install** action.
- [ ] **BYO API key**:
  - [ ] Desktop **Settings → Providers & Auth → + Add provider** → save + **Test**.
  - [ ] CLI `tria --api`, `/api list`, `/api add`, `/api test <name>`, `/api remove <name>`.
- [ ] **Local-only privacy mode** (Settings → Appearance → On):
  - [ ] Blocks saving/testing remote `https://` API profiles, `git.push`, `git.createPr`, `deploy.run`, `deploy.recent`, and `gh run list` in Git overview.
  - [ ] Allows local `http://127.0.0.1:11434/v1` profiles.
  - [ ] Turn **Off** when done testing remote features.

### C. Composer Controls: Auto Routing, Effort Slider & Economy Mode
- [ ] **Auto Model Switching**:
  - [ ] Desktop: Click the **`Auto`** button in the composer footer (and toggle **Auto switch** inside the Effort popover).
  - [ ] CLI: Run `/auto-model`.
  - [ ] Send a quick question, a UI/image task, an architecture/security task, and a `/workflow` → verify `Auto route` picks the appropriate installed agent, model tier, and effort (`high`/`medium`/`low`).
- [ ] **Effort Slider Popover (Desktop) & `/effort` (CLI)**: Click effort in footer, drag/click/arrow-key across `Default / Low / Medium / High / XHigh`.
- [ ] **Economy Mode (`/economy` + Effort popover toggle)**:
  - [ ] Verify prompts compress filler words, high effort caps to `medium`, and `/usage` shows savings.
  - [ ] Set low-quota threshold high temporarily in Settings → Usage & Budget → verify low-usage banner offers **Economy mode** and **Hand off**.

### D. Multi-Queue & Queued Attachments (CLI + Desktop)
- [ ] Start a long turn, then **while busy**:
  - [ ] Stage 1+ images/files (paste `Ctrl/Cmd+V`, `+` button, `/attach <path>`, or drag bare image path in CLI).
  - [ ] Submit a follow-up prompt → verify it enters the queue (`N queued` pill in Desktop / `/queue` in CLI) and clears the composer for the next item.
  - [ ] Queue a second turn with a *different* image → verify attachments stay bound to their own queued turn and never leak into the active turn.
- [ ] Test **`/queue`** (list, remove one, promote to next, clear all), **`/next`** (abort current and advance), and **`/stop` / `Esc`** (abort and pause remaining queue).
- [ ] Test **`/new` / `/clear` / `/resume`** while queue is paused → verify old queued prompts/files are discarded and never fire in the new chat.

### E. Mid-Task Context Injection (`++`, `/inject`, `+ Context`)
- [ ] Start a task, then **mid-run**:
  - [ ] CLI: Run `/inject also add input validation` or type `++ also add input validation` and press Enter.
  - [ ] Desktop: Type a note and click **`+ Context`** (or prefix with `++` and press Enter).
  - [ ] Attach a forgotten `.png` or `.txt` first, then send `++ include this` → verify it merges into the active run without restarting from scratch or redoing finished edits.
  - [ ] Verify injecting an `audio/*` file into a non-Google (`codex`/`claude`) active run shows a clean error instead of failing silently.

### F. Audio Dictation vs. Audio Recording & Pushing
- [ ] **Dictation (speech → text)**:
  - [ ] CLI: `Ctrl+R` or `/transcribe`, plus `/voice` (choose Apple Speech / Whisper / English / Amharic).
  - [ ] Desktop: Click the **`AudioLines`** (wave) icon → speak → finish → transcript inserts into composer text.
- [ ] **Record & Attach Audio Clip (`.wav` pushed to agent)**:
  - [ ] CLI: Run `/record` → speak → press Enter to finish → `.wav` clip stages as an attachment (and `/clear files` removes the temp `.wav` and `tria-rec-*` dir).
  - [ ] Desktop: Click the **`Mic`** icon → speak → finish → `.wav` clip stages as an attachment; send on `agy`/`gemini` (or with `Auto` / `/auto` on).

### G. Media, Charts & Right-Hand Pane
- [ ] Attach up to **10 files/images** in one turn; verify `>1568px` raster images downscale automatically.
- [ ] Ask the model to output a ` ```chart ` JSON block (`bar`, `line`, `pie`) and a static ` ```svg ` diagram:
  - [ ] Desktop renders inline SVG charts/diagrams; clicking opens them enlarged in the right-hand pane.
  - [ ] CLI renders clean Unicode bar charts.
- [ ] Drag the left edge of the right pane (`260px–760px`), open `.md`/code/image/video files in tabs, and test **Browser** tab on `http://localhost:<PORT>`.
- [ ] **Changes pane**: Test per-file **Revert file**, header **Revert all**, task-group **Undo** (`/restore`), blast-radius banner, `.ipynb` cell-only diffs, and secret scanner (`⚠` masked preview).

### H. Desktop Sidebar: Background Tasks & Finished (Unviewed)
- [ ] Start 2+ tasks in different projects/chats; switch to Chat A while Chat B is still running.
- [ ] Wait for background Chat B to finish → verify Chat B moves into the **`Finished`** sidebar section labeled **`Unread`** (with green check).
- [ ] Click one finished task → opens it and clears it from **Finished**.
- [ ] Click **`×`** on another finished task → dismisses it cleanly from the sidebar without bouncing back to **Tasks**.

### I. Agents, Workflows, Parallel & Skills
- [ ] **`/agent` / `/harness`** & **`/models`**: Switch providers (`codex`, `claude`, `gemini`, `agy`, `free`, `api`) and check `/handoff` + `/handoff edit`.
- [ ] **`/agents`** (and Desktop Agents modal): Run built-in specialists (`/senior-qa`, `/architect`, `/reviewer`, `/senior-engineer`, `/frontend-dev`, `/backend-dev`, `/docs-writer`), and create/export a custom agent.
- [ ] **`/workflow` / `/workflows`** (and Desktop Workflows modal): Run `/build`, `/fix`, `/ship`, `/deep-audit`, `/frontend-polish`, and create/import/export a custom workflow (`/workflow new`).
- [ ] **`/parallel`**: Run 2+ tasks across isolated Git worktrees, inspect patches separately, and apply/discard one.
- [ ] **`/skills`**: Verify project/global `.tria/skills/*/SKILL.md` commands appear and run.
- [ ] **`/plan` & `/approve`**: Plan in read-only mode, switch mode, run `/approve` (verify routed agents/models match confirmation when `Auto` is ON).

### J. Git, Worktrees, CI/CD & Live Deploy (`/git` + Git Tab)
- [ ] Open **`/git`** (CLI) and right-pane **`Git`** tab (Desktop):
  - [ ] View status, branches, worktrees, commits, CI runs, and recent deploys.
  - [ ] Switch / create branch (verify blocked in **Plan** mode).
  - [ ] Add & remove a `.tria/worktrees/...` worktree (verify `node_modules`/`.venv` symlinked).
  - [ ] **Sync main** (rebase), **Merge** (with squash option), **Prune** merged worktrees/branches.
  - [ ] **Safe commit** (secret scan blocks fake key `sk-proj-...`), **Push**, **Create PR (`gh`)**, and **1-click Ship PR** (`/git ship`).
  - [ ] **Generate CI/CD or Deploy workflow** (`.github/workflows/ci.yml`, Vercel, Fly, Supabase, Railway, Cloudflare, Docker, Release) + check GitHub Secrets checklist.
  - [ ] **Live Deploy**: Preview deploys on click; **Production** requires two-step **`Confirm Prod`** click.

### K. Database & Backend Workbench (`/db` + DB Tab)
- [ ] Open **`/db`** (CLI) and right-pane **`DB`** tab (Desktop) in a repo with a `.db`/`.sqlite` file or `DATABASE_URL`:
  - [ ] Inspect tables, columns, and row counts.
  - [ ] Run read-only `SELECT` / `PRAGMA` / `EXPLAIN` (renders Markdown table).
  - [ ] Verify `DELETE`/`DROP`/`UPDATE` is blocked in Plan mode and without confirmation.
  - [ ] Test **Local HTTP Endpoint Tester** against `http://localhost:<PORT>` (and verify external non-local URLs are rejected).

### L. Verification, E2E Video & Preview (`/verify`, `/preview`, `/export`)
- [ ] Run **`/verify`** (and header **Verify** / **Fix & re-verify**).
- [ ] Run **`/preview http://localhost:<PORT>`** → screenshot renders inline in chat.
- [ ] Run **`/preview e2e <url-or-cmd>`** (or with `tria-e2e.json`) → captures `.webm` video + `final.png` into chat.
- [ ] Run **`/export`** and **`/export evidence`** → verify Markdown & environment/lockfile hash header.

### M. All Settings & Utility Commands Reference
Verify each setting / command behaves as expected:
- **Settings → General**: Theme, Accent, Verbose activity, Send on Enter, Pipeline suggestions, Economy mode, Auto model switching, Local-only mode, Editor (`/editor` + `Ctrl+E` + `/open`).
- **Settings → Chat Context**: Pinned notes (`/context`, max 5), Antigravity context (`/agy-context`: Native vs Minimal), Prompt improvement (`/improve`: off / preview / always), Project rules (`TRIA.md`, `/rules` / `/md`), Exclusions (`.triaignore`, `/ignore`).
- **Settings → Permissions**: Mode (`plan` / `manual` / `auto` / `full`, `Shift+Tab`), Saved approvals (`/permissions`).
- **Settings → Usage & Budget**: Token budget per chat, Low-usage alert %, 7-day usage (`/usage`, `/usage local`), Account limits.
- **Settings → Tools & Diagnostics**: `/doctor`, `/rtk`, `/mcp` (`list`, `test`, `add`, `remove`), `/fonts`, `/copy`, `/mouse`, `/changes`, `/tasks`, `/resume`, `/search`, `/rename`, `/delete`.

---

## 4. Sign-Off Notes
| Area | Pass / Fail | Notes |
|---|---|---|
| Clean reset, CLI install & Desktop build | | |
| Onboarding, Auth, Deploy accounts & Local-only | | |
| Auto model switching, Effort slider & Economy mode | | |
| Multi-queue + queued attachments (CLI & Desktop) | | |
| Mid-task `++` / `/inject` / `+ Context` | | |
| Dictation (`AudioLines`) & `/record` (`Mic`) | | |
| Media, inline charts, Changes pane & Secret scan | | |
| Desktop Sidebar `Tasks` & `Finished (Unread)` | | |
| `/git` (worktrees, CI/CD, Ship PR, Prod deploy) | | |
| `/db` (SQLite/Postgres schema, SQL & HTTP tester) | | |
| `/verify`, `/preview e2e`, `/export evidence` | | |
