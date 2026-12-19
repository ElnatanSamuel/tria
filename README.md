<p align="center"><img src="assets/tria.png" width="400" alt="Tria, an angular mint trefoil beside the name"></p>

# Tria

Switch between Codex, Claude Code, Gemini CLI and Antigravity in one terminal. Keep your project conversation when you switch, or run a multi-stage workflow with a different model for planning, coding and review.

**0.8.0-beta.2 · Node.js 22+ · macOS and Linux.** Tria is an independent local CLI client. It runs the coding CLIs you install; their sign-ins, billing, permissions and usage limits still apply.

## Install on a Mac

1. Install [Node.js LTS](https://nodejs.org/) with npm. You can install Codex or Claude Code from `/auth`.
2. Unzip the download. In Terminal, type `cd ` with a trailing space, drag the extracted folder containing `install.sh` into the window and press Return.
3. Check your Node version and run the installer.

```sh
node -v
sh install.sh
```

RTK setup is **optional** (see [Token savings](#token-savings)). Run `tria --rtk` later or use `TRIA_RTK=1 sh install.sh` on macOS. This may install RTK via Homebrew and change global CLI settings.

4. Open a trusted project directory and run `~/.local/bin/tria`. To use the short command in zsh, run this once if `command -v tria` prints nothing.

```sh
echo 'export PATH="$HOME/.local/bin:$PATH"' >> ~/.zshrc
export PATH="$HOME/.local/bin:$PATH"
```

The installer builds from source (`dist/`), runs the test suite, and links `~/.local/bin/tria` to `dist/ui/tria.mjs`. No sudo or global npm package is needed. Use `/update /path/to/extracted-release` to upgrade from a trusted release.

## Token savings

Tria cuts token usage out of the box across **all four agents** (Codex, Claude Code, Gemini CLI, Antigravity):

- **Auto project tree (once per new chat)** — on the first turn of a fresh conversation, Tria injects a compact project tree (up to 4 levels / 80 entries) so agents don't waste tool calls listing directories. Skipped on follow-up turns.
- **Smart default ignores** — automatically excludes `.git/`, `node_modules/`, `.next/`, `.expo/`, `.turbo/`, `.cache/`, `coverage/`, `target/`, `dist/`, `build/`, `.venv/`, `__pycache__/`, `*.min.js`, `*.min.css`, `*.map`, and lockfiles (`package-lock.json`, `yarn.lock`, `pnpm-lock.yaml`, `bun.lockb`). Add custom patterns with `/ignore private/` or `/ignore *.log` (saved in `.triaignore`).
- **Lean cross-agent prompts** — every agent is told to use the tree, read only needed line ranges, skip lock/build/generated files, and stay concise. Prior-chat handoff is capped at the last 4 turns / 5,000 chars.
- **Optional RTK integration** — enables compact command output for supported CLIs:
  - Enable during install on macOS: `TRIA_RTK=1 sh install.sh`
  - Enable later: `tria --rtk`
  - Check savings inside Tria: `/rtk`

## Controls

| Control | Action |
| --- | --- |
| `/` | Browse core commands (bare `/` omits saved workflows). Typing a prefix matches commands, auto-loaded skills (amber — inserts `/<skill> ` so you can add context), and saved workflows. |
| `Shift+Tab` | Cycle supported permission modes (`mode: <current>` in footer), skipping Full Access. |
| `Ctrl+A` or `/attach` | Choose a file, paste an image, or remove one. Backspace on an empty draft removes the last attachment. ⌘V pastes text or file paths. Clipboard images require a terminal that forwards ⌘V or the Paste image menu. |
| `Ctrl+O` / `/files` | Enable or disable the touched-files diff pane (stays open across restarts until disabled; `Shift+↑`/`↓` switches files). |
| `Ctrl+T` | Expand tool activity and longer diffs. |
| `Ctrl+K` or `/tasks` | See the current agent and its latest activity. Stop the agent or cancel an independent check such as `/usage`, `/doctor`, `/diff`, `/rtk`, `/mcp list` or `/mcp test`. Provider commands stop with their agent turn. |
| `Esc` or `/stop` | Stop the current agent and pause the queue. Existing edits remain. |
| `Ctrl+X` or `/next` | Stop the agent and start the next queued prompt. With a paused queue, use `/next` to resume. |
| `/queue` | View, remove, clear, or immediately run queued prompts. Non-task tools & menus (`/tools`, `/themes`, `/copy`, `/mouse`, `/usage`, etc.) open immediately while busy without queueing. |
| `/workflow` | Manage, build, or run multi-stage workflows (`plan → code → review`). Prompts to switch agent, retry, skip, or stop if a stage hits a rate/usage limit. |
| `Ctrl+B` or `/mouse select` / `/mouse scroll` | Toggle native selection (default) and wheel scrolling. During questions, Ctrl+P/N scrolls chat and PgUp/Dn scrolls long details. |
| `/usage` | Print inline token totals and available provider limits. |
| `/copy` / `Ctrl+Y` | Copy the last reply, question, or full chat. |
| `/tools` | Open More Tools (`mode`, `auth`, `improve`, `rtk`, `themes`, `rules`, `mcp`, `ignore`, `context`, `checkpoint`, `diff`, `files`, `sessions`, `detach`, `native`). |
| `/context <notes>` | Pin extra sticky notes sent on top of shared chat history for this chat. |
| `/ignore <pattern>` | Append a path or glob to `.triaignore` (`/ignore` with no args shows current rules). |
| `/detach` | Clear saved native provider thread IDs while keeping local chat history (next turn starts fresh provider sessions). |
| `/changes` / `/undo` | Review recorded changes and selectively restore a recent file. |
| `/checkpoint` | Save a Git snapshot of tracked files, including excluded tracked files. |

See the [usage guide](docs/usage.md) for permission modes, questions, attachment support and native session limits.

## Security & privacy

- **No stored API keys or OAuth tokens.** Tria does not hold, collect, proxy, or store provider credentials. It runs the official coding CLIs you installed and signed into locally.
- **No telemetry or cloud sync.** Everything Tria saves lives locally as plain text in `~/.tria-cli` (file permissions restricted via `umask 0o077`).
- **Provider environment isolation.** When spawning an agent CLI, Tria strips unrelated provider environment variables so one CLI does not inherit another provider's credentials.
- **Secret redaction.** CLI failure messages and MCP outputs redact common token, key, bearer, and secret patterns before display.
- **Shared context notice.** Switching agents shares earlier messages and attached files from the current chat with the provider you select.
- **`.triaignore` scope.** Ignore patterns filter Tria's own reads, diffs, and project tree. Native CLI tools still operate with their own filesystem permissions.
- **One process per project.** `Esc` stops the running task but does not undo edits already written to disk (use `/undo` or `/checkpoint`).

Use `TRIA_LOGO=0 tria` if your font displays boxes.

## Troubleshooting

- **No agents detected** — run `command -v codex claude gemini agy` in the same shell. Tria finds executables on `PATH`, not aliases.
- **`agy` headless permission error** — in headless (`stream-json`) mode, `agy` cannot prompt for command approval under `manual`. Use `Shift+Tab` to switch to `edits` / `auto`, or `/mode full`.
- **RTK setup incomplete** — the CLI runs fine without it. Check `rtk --version` and retry with `tria --rtk`.
- **Stale provider thread** — use `/detach` to retain local history and start new native sessions.
- **Uninstall** — remove `~/.local/bin/tria` and `~/.local/share/tria-terminal`. This leaves chat history and separate RTK settings intact.

## Development

```
src/
  ui/       tria.jsx, Chat.jsx, Prompt.jsx, Dialog.jsx, menus.mjs, transcript.mjs, clipboard.mjs
  agents/   engines.mjs, codex-turn.mjs, account.mjs, interaction.mjs, providers.mjs, profiles.mjs, setup.mjs
  core/     workflow.mjs, project.mjs, store.mjs, checkpoint.mjs, tools.mjs, prompts.mjs, media.mjs, controls.mjs, usage.mjs, brand.mjs
dist/       esbuild output (gitignored)
tests/      tests.mjs, interaction.test.mjs, test-sandbox.mjs
```

Read [CONTRIBUTING.md](CONTRIBUTING.md). Source code uses the [ISC license](LICENSE).

### Sign in to one provider

Run `/auth codex` and confirm the optional install if prompted. Tria installs the official `@openai/codex` package into `~/.local/share/tria-providers`, then starts `codex login`. Claude Code has a similar option with `/auth claude`. Existing executables on `PATH` take precedence.

For Antigravity use `/auth agy`. If missing, follow the displayed official Google setup guide first. Sign in within the official `agy` process and quit it to return. Tria does not import Google OAuth tokens. The footer shows the active agent/model, current permission mode (`mode: <current>`, cycled with `Shift+Tab`), and reported project tokens for today and seven calendar days.
