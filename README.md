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
| `Ctrl+R` or `/transcribe` | Record a draft. Finish with Enter or Ctrl+R. Esc discards the recording. Use `/voice` to select an engine. |
| `Ctrl+A` or `/attach` | Choose a file, paste an image, or remove one. Backspace on an empty draft removes the last attachment. ⌘V pastes text or file paths. Clipboard images require a terminal that forwards ⌘V or the Paste image menu. |
| `Ctrl+O` / `/files` | Enable or disable the touched-files diff pane (stays open across restarts until disabled; click a file or use `Shift+↑`/`↓` to switch files). |
| `Jump to bottom ↓` | Click the bottom-right badge or press `End` to jump back to the latest message when scrolled up. |
| `Ctrl+T` | Expand tool activity and longer diffs. |
| `Ctrl+K` or `/tasks` | See the current agent and its latest activity. Stop the agent or cancel an independent check such as `/usage`, `/doctor`, `/diff`, `/rtk`, `/mcp list` or `/mcp test`. Provider commands stop with their agent turn. |
| `Esc` or `/stop` | Stop the current agent and pause the queue. Existing edits remain. |
| `Ctrl+X` or `/next` | Stop the agent and start the next queued prompt. With a paused queue, use `/next` to resume. |
| `/queue` | View, remove, clear, or immediately run queued prompts. Non-task tools & menus (`/tools`, `/themes`, `/copy`, `/mouse`, `/usage`, etc.) open immediately while busy without queueing. |
| `/workflow` | Manage, build, export/import (`/workflow export <name>`, `/workflow import <file>`), or run multi-stage workflows. Prompts to switch agent, retry, skip, or stop if a stage hits a rate/usage limit. |
| `/parallel <task>` | Run multiple installed agents concurrently in isolated Git worktrees, then review and apply a chosen diff. |
| `/handoff` | Preview the persistent project record (`objective`, `decisions`, `files`, `tests`, `constraints`) shared on agent switches. |
| `/permissions` | View and revoke scoped approvals (`Allow once`, `Allow for this task`, `Allow for this session`, `Always allow this exact command`, `Deny`). |
| `↑↓` / `Shift+↑↓` | Scroll the chat / recall previous prompts. Plain arrows select options in menus and questions. |
| `/clear` | Start fresh on the next turn, including new provider threads. Usage totals stay unchanged. `/resume` reopens an older conversation. |
| `Ctrl+B` or `/mouse select` / `/mouse scroll` | Toggle native selection (default) and wheel scrolling. During questions, Ctrl+P/N scrolls chat and PgUp/Dn scrolls long details. |
| `/usage` | Print inline token totals and available provider limits. |
| `/copy` / `Ctrl+Y` | Copy the last reply, question, or full chat. |
| `/tools` | Open More Tools (`mode`, `permissions`, `auth`, `improve`, `rtk`, `themes`, `rules`, `mcp`, `ignore`, `context`, `handoff`, `checkpoint`, `diff`, `files`, `sessions`, `detach`, `native`). |
| `/context <notes>` | Pin extra sticky notes sent on top of shared chat history for this chat. |
| `/ignore <pattern>` | Append a path or glob to `.triaignore` (`/ignore` with no args shows current rules). |
| `/detach` | Clear saved native provider thread IDs while keeping local chat history (next turn starts fresh provider sessions). |
| `/changes` / `/undo` | Review recorded changes and selectively restore a recent file. |
| `/checkpoint` | Save a Git snapshot of tracked files, including excluded tracked files. |

See the [usage guide](docs/usage.md) for permission modes, questions, attachment support and native session limits.

### Dictate a draft on macOS

Press **Ctrl+R** or choose **Ctrl+A → Transcribe microphone**. The input turns into a live microphone level display with a timer and transcript preview. Press **Ctrl+R** again or **Enter** to append the final text to your draft. **Esc** cancels and keeps your previous draft. Nothing is sent until you submit the draft. Microphone access and the Swift compiler at install time are required.

**Local Whisper** is selected automatically when both whisper-cli and a model are available. On macOS, install `whisper-cpp` with Homebrew and place [the English small Q5 model](https://huggingface.co/ggerganov/whisper.cpp/blob/main/ggml-small.en-q5_1.bin) at `~/.tria-cli/voice/ggml-small.en-q5_1.bin`. For other models, set `TRIA_WHISPER_MODEL` to an absolute file path and `TRIA_WHISPER_LANGUAGE` to the language code. Set `TRIA_WHISPER_CLI` for a custom executable path. Whisper previews recent speech locally in short windows and processes the full recording (up to two minutes) when you finish. The preview can change as you speak. Temporary audio files are deleted on completion or cancellation.

Choose a dictation mode with `/voice` or **Ctrl+A → Dictation language and engine**. Tria remembers this choice per project.

- `/voice apple` uses Apple’s on-device recognizer in the Mac system language. It requires Speech Recognition permission and finishes after 55 seconds.
- `/voice en` uses Whisper in English.
- The live preview keeps completed phrases and shows up to eight lines. On macOS and Linux, install.sh installs [Noto Serif Ethiopic](src/fonts/OFL.txt) for your user account and adds Nyala and Noto Serif Ethiopic to the default VS Code user settings if VS Code has been set up. Reopen VS Code after installing. Workspace overrides and other terminals control their own fonts. Set `TRIA_FONTS=0` to skip font setup. Uninstalling Tria leaves these user settings and fonts in place.
- `/voice am` uses Whisper for አማርኛ (Amharic). Use [Amharic Whisper Tiny](https://huggingface.co/b1n1yam/shook-tiny-amharic-stage2-polish/tree/4dc4d84b222a99a21ce71b5d9c41238df4c5d2e3) for better accuracy. With that revision’s weights and [multilingual Whisper](https://huggingface.co/ggerganov/whisper.cpp/blob/main/ggml-small-q5_1.bin) downloaded, run `python3 src/voice/convert_amharic.py model.safetensors ggml-small-q5_1.bin ~/.tria-cli/voice/ggml-amharic.bin` from the repository. Alternatively set `TRIA_WHISPER_AM_MODEL` to a compatible local model. Review the live preview and final draft for mistakes.

All three use the same inline waveform, partial transcript, Ctrl+R and Esc controls.

### Reuse a workflow in another folder

Saved slash workflows in `/workflows` are shared across projects on this computer. Export or import workflows between machines with `tria workflow export <name>` and `tria workflow import <file.json>` (or `/workflow export` / `/workflow import` inside Tria). At first launch Tria imports existing definitions into `~/.tria-cli/workflows.json`. Different definitions with the same name get numbered suffixes. Changes and deletions apply across folders. Chats, provider sessions, permissions and default role settings stay local to each project. A step that references a skill looks it up in the current project or your home skill directories. Install the skill in `~/.tria/skills/<name>/SKILL.md` to use it across projects.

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
- **Read-only workflow steps** use Plan permissions (`read`, `search`, `fetch`, plus safe inspection commands like `ls`, `cat`, `head`, `tail`, `wc`, `tree`, `du`, `df`, `which`, `ctags -x`, `rg`, `grep`, `find` without `-exec`/`-delete`, read-only `git status`/`diff`/`log`/`show`, and pipes between them like `rg ... | head`). Shell chains (`&&`, `||`, `;`), redirects (`>`), or write commands are blocked unless you run an editing (`code`) step or `Manual` mode.
- **RTK setup incomplete** — the CLI runs fine without it. Check `rtk --version` and retry with `tria --rtk`.
- **Stale provider thread** — use `/detach` to retain local history and start new native sessions.
- **Uninstall** — remove `~/.local/bin/tria` and `~/.local/share/tria-terminal`. This leaves chat history and separate RTK settings intact.

## Development

```
src/
  ui/       tria.jsx, Chat.jsx, Prompt.jsx, Dialog.jsx, VoiceInput.jsx, menus.mjs, transcript.mjs, clipboard.mjs, workflows.mjs, dictation.mjs, whisper.mjs, approval.mjs, effort.mjs, links.mjs
  core/     workflow.mjs, flow-store.mjs, record.mjs, parallel.mjs, project.mjs, store.mjs, checkpoint.mjs, changes.mjs, diagnostics.mjs, progress.mjs, tasks.mjs, tools.mjs, prompts.mjs, media.mjs, controls.mjs, update.mjs, usage.mjs, brand.mjs
  agents/   engines.mjs, agy-turn.mjs, codex-turn.mjs, account.mjs, activity.mjs, effort.mjs, interaction.mjs, permissions.mjs, manual.mjs, providers.mjs, profiles.mjs, setup.mjs
  fonts/    install.mjs, NotoSerifEthiopic-VF.ttf
  voice/    main.swift, build.sh, convert_amharic.py
dist/       esbuild output (gitignored)
tests/      tests.mjs, interaction.test.mjs, test-sandbox.mjs, live.mjs, mcp-probe.mjs
```

Read [CONTRIBUTING.md](CONTRIBUTING.md). Source code uses the [ISC license](LICENSE).

### Sign in to one provider

Run `/auth codex` and confirm the optional install if prompted. Tria installs the official `@openai/codex` package into `~/.local/share/tria-providers`, then starts `codex login`. Claude Code has a similar option with `/auth claude`. Existing executables on `PATH` take precedence.

For Antigravity use `/auth agy`. If missing, follow the displayed official Google setup guide first. Sign in within the official `agy` process and quit it to return. Tria does not import Google OAuth tokens. The footer shows the active agent/model, current permission mode (`mode: <current>`, cycled with `Shift+Tab`), and reported project tokens for today and seven calendar days.
