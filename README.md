<p align="center"><img src="assets/tria.png" width="400" alt="Tria, an angular mint trefoil beside the name"></p>

# Tria

Switch between Codex, Claude Code, Gemini CLI and Antigravity in one terminal. Keep the project conversation when you switch, or run a multi-stage workflow with a different model for planning, coding and review.

**0.8.0-beta.2 · Node.js 22+ · macOS and Linux.** Tria is an independent local CLI client. It runs the coding CLIs you install. Their sign-ins, billing, permissions and usage limits still apply.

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

The installer builds from source (`dist/`), runs the test suite, and links `~/.local/bin/tria` to `dist/ui/tria.mjs`. No sudo or global npm package is needed. Keep the source folder. Use `/update /path/to/extracted-release` to upgrade from a trusted release.

## Token savings

Tria cuts token usage out of the box across **all four agents** (Codex, Claude Code, Gemini CLI, Antigravity):

- **Auto project tree (once per new chat)** — on the first turn of a fresh conversation, Tria injects a compact project tree (up to 4 levels / 80 entries) so agents don't waste tool calls listing directories. It is skipped on follow-up turns.
- **Smart default ignores** — automatically excludes `.git/`, `node_modules/`, `.next/`, `.expo/`, `.turbo/`, `.cache/`, `coverage/`, `target/`, `dist/`, `build/`, `.venv/`, `__pycache__/`, `*.min.js`, `*.min.css`, `*.map`, and lockfiles (`package-lock.json`, `yarn.lock`, `pnpm-lock.yaml`, `bun.lockb`). Add your own patterns anytime with `/ignore private/` or `/ignore *.log` (saved in `.triaignore`).
- **Lean cross-agent prompts** — every agent is instructed to use the tree, read only needed line ranges, skip lock/build/generated files, and keep replies concise. Prior-chat handoff is capped at the last 4 turns / 5,000 chars.
- **Optional RTK integration** — enables compact command output for supported CLIs:
  - Enable during install on macOS: `TRIA_RTK=1 sh install.sh`
  - Enable later: `tria --rtk`
  - Check token savings inside Tria: `/tools` → `/rtk` (or run `/rtk`)

## First session

Launch `tria` in your project. Run `/doctor` to check installed CLIs. Native MCP listings may start configured servers. Use `/auth` if you need to sign in, then `/agent` and `/models`.

| Control | Action |
| --- | --- |
| `/` | Browse commands and auto-loaded local skills (highlighted in amber). Selecting a skill inserts `/<skill> ` so you can add context before running it. |
| `↑` and `↓` | Recall prompts from this chat (only arrow keys recall history; arrows navigate while `/` picker or menus are open). |
| Trackpad / wheel | Drag to highlight and use ⌘C on macOS by default. Ctrl+B switches between selection and wheel scrolling, even during a question. You can also use `/mouse select` or `/mouse scroll`. |
| `Cmd+Backspace` / `Ctrl+U` | Clear the entire input line. |
| `PgUp/PgDn` | Scroll chat or long question details. During questions, `Ctrl+P/N` always scrolls chat. Arrows select answers. |
| `⌘V` | Paste text or a media file path. For clipboard images, use ⌘V if the terminal forwards the shortcut, or choose Paste image in the attachment menu on macOS. |
| `Ctrl+A` or `/attach` | Choose a file, paste an image, or remove a specific attachment. Backspace on an empty input removes the last one. |
| `/clear files` | Remove attached images without clearing your chat. |
| `Shift+Tab` | Cycle supported permission modes (`mode: <current>` in the footer), skipping Full Access. |
| `Ctrl+O` / `/files` | Toggle the touched-files diff pane (remembered across restarts). |
| `Ctrl+T` | Expand tool activity and longer diffs. |
| `Esc` | Cancel the current interaction or stop a running task. |
| Queue while busy | Keep typing and press Enter while an agent is working to queue the next message automatically. |
| `/workflow` | Manage, build, or run multi-stage workflows (`plan → code → review`). Prompts you to switch agent, retry, skip, or stop if a stage hits a rate/usage limit. |
| `/usage` | Print inline token totals and available provider limits. |
| `/copy` / `Ctrl+Y` | Copy the last reply, question, or full chat. |
| `/tools` | Open More Tools (mode, auth, improve, rtk, themes, rules, mcp, ignore, context, checkpoint, diff, files, sessions, detach, native). |
| `/context <notes>` | Pin extra sticky notes sent on top of shared chat history for this chat. |
| `/ignore <pattern>` | Append a path or glob to `.triaignore` (`/ignore` with no args shows current rules). |
| `/clear` and `/resume` | Start fresh or return to a saved chat. |
| `/doctor` | Check CLI compatibility, sign-in signals and native MCP listings. |
| `/changes` and `/undo` | Review recorded changes and selectively restore a recent file. |
| `/editor` and `Ctrl+E` | Select an editor and open the selected file. |
| `/search`, `/rename`, `/export`, `/delete` | Manage local chats. |
| `/checkpoint` | Save a Git snapshot of tracked files, including excluded tracked files. |

See the [usage guide](docs/usage.md) for permission modes, questions, attachment support and native session limits.

## Privacy and compatibility

Chat history is plain text in `~/.tria-cli`. Switching agents shares earlier messages and files with the selected provider. Use one process per project. Review `TRIA.md` and `.triaignore` before starting. Ignore patterns filter Tria's reads and project tree; native CLI tools can still read workspace files. `Esc` does not undo edits.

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
