<p align="center"><img src="assets/tria.png" width="340" alt="Tria"></p>

# Tria

Run **Codex, Claude Code, Gemini CLI, and Antigravity** in one terminal. Switch agents during a conversation, pass work from one agent to the next, or compare several solutions to the same problem.

**Public beta · macOS, Linux and Windows preview · Node.js 22+**

[Install](#install) · [Desktop preview](desktop/README.md) · [Agents](#specialist-agents) · [Parallel](#parallel-tasks) · [Workflows](#build-a-repeatable-workflow) · [Shortcuts](#terminal-controls) · [Usage guide](docs/usage.md)

## Choose how to work

| Goal | Try this in Tria | What happens |
| --- | --- | --- |
| Check release risks | `/senior-qa Test the login changes` | Inspect changes, run permitted checks and report gaps. |
| Get a second opinion | `/agent` | Switch providers and carry recent context into the next turn. |
| Have one agent plan, another implement, and a third review | `/workflow Fix the failing login test` | Each stage builds on the previous result. You approve the plan before coding. |
| Run different tasks at once | `/parallel` | Choose a CLI, model and supported effort per task. Review each patch separately. |
| Reuse an audit and repair process | `/workflow new` | Choose **Audit → Fix**, configure the steps, and save your own slash command. |

Tria runs locally and uses the coding CLIs you sign in to. Each provider's permissions, billing, usage limits, and data policies still apply.

## Install

Install [Node.js 22 or later](https://nodejs.org/) with npm and Git. Open the extracted project in a terminal. The same command runs on macOS, Linux and native Windows.

```sh
node install.mjs
```

Reopen your terminal, go to a trusted project and run `tria`. Use `/doctor` to check providers and optional tools. Sign in to at least one supported coding CLI.

| Platform | Launcher | Desktop integration |
| --- | --- | --- |
| macOS | `~/.local/bin/tria` | Native file picker, clipboard and Apple dictation. Build the microphone helper with Xcode Command Line Tools. |
| Linux | `~/.local/bin/tria` | Use wl-clipboard on Wayland or xclip on X11. Zenity or KDialog enables a file picker. |
| Windows preview | `%LOCALAPPDATA%\Tria\bin\tria.cmd` | Use Windows Terminal and Windows PowerShell. The installer adds the launcher directory to your user PATH. Use `node install.mjs --no-path` to skip that step. |

On Windows you can launch immediately from PowerShell with `& "$env:LOCALAPPDATA\Tria\bin\tria.cmd"`. On Linux without desktop utilities use `/attach` followed by a file path. Use native Windows executables or standard global npm installations of the coding CLIs. Arbitrary batch wrappers are unsupported.

The installer builds a staged copy and tests it before switching the launcher. Font setup is optional. Run `/fonts` from Tools to install [Noto Serif Ethiopic](src/fonts/OFL.txt) for your account and add terminal font fallbacks to VS Code across projects. For unattended setup, set `TRIA_FONTS=1` before installing. Existing font settings are preserved on upgrade. The original `sh install.sh` command still works on macOS and Linux.

**Verification status** — GitHub Actions runs the shared tests and installer checks on native macOS, Ubuntu and Windows runners. Skipped tests fail CI. [Run the checks from a Mac](docs/testing.md). Provider availability, tool restrictions and microphone access vary by OS. Run `/doctor` for a disposable filesystem probe.

### Read-only requirements

Plan, Manual inspection and read-only workflow or Parallel steps use the following protections. A failed restricted launch stops the request. Tria applies approved Manual edits separately.

- **macOS** uses sandbox-exec to block project writes.
- **Linux** requires a C compiler, Linux development headers and enabled Landlock ABI 3 or later. The restricted process can write to private temporary storage and /dev/null. Landlock here restricts writes only—it does not block file reads (such as `~/.ssh`, `~/.aws`, or `.env`), nor does it cover all metadata or network operations.
- **Windows** requires the .NET Framework 4 compiler and AppContainer support. The restricted CLI receives a temporary filtered project copy without Git metadata, linked files or installed dependencies. Large copies can take time. Host login state, local servers and provider dependencies may be inaccessible.
- **Codex** uses its own sandbox. Tria requires a read-only confirmation before sending a restricted prompt.

The probe checks filesystem operations by a local process and its child. External services, other running processes and explicit approvals can have additional side effects. Test provider compatibility in a disposable checkout.

<details>
<summary>Use the shorter <code>tria</code> command</summary>

If `command -v tria` prints nothing, add the following line to your shell startup file, such as `~/.zshrc` or `~/.bashrc`, then reopen your terminal.

```sh
export PATH="$HOME/.local/bin:$PATH"
```

</details>

### First session

1. Run `/doctor` to check which providers Tria can find. Use `/auth` to sign in. `/auth agy` returns to Tria after Google sign-in using `agy login`, with `agy acp --login` for older versions. Check sign-in with `/doctor` or `agy login --status` where supported. Tria can offer to install Codex or Claude Code if missing.
2. Choose an agent with `/agent`, a model with `/models`, and a reasoning level with `/effort` where supported.
3. Try a question such as **Where does this project validate a login request?** Press **Ctrl+T** to inspect tool activity.
4. Use `/handoff` to see the project record before switching agents. Pin important constraints with `/context Keep the public API unchanged`.

**Each launch opens a fresh chat.** Your agent, model, effort, and permission mode save immediately, even before your first message. Reopen the same directory to restore them. New folders inherit your most recently selected native agent and saved model and effort defaults, with Manual permissions. Full Access expires after one task. Custom Gateway requires explicit selection.

## Specialist agents

Open **`/agents`**, select **Senior QA**, type what you want checked and press Enter. You can also type the command directly.

```text
/senior-qa Check the current diff, run the login tests and report any release blockers.
```

Use `/agent` to choose a coding CLI such as Claude Code or Codex, then `/models` to choose its model. Use `/agents` for reusable specialists with their own instructions and permissions. The `/harness` alias still works.

- **Read-only** profiles include `/senior-qa`, `/architect` and `/reviewer`. Use Manual mode for QA if you want to approve test commands when supported. Plan mode may prevent test execution. Tests can create files or have other side effects, so inspect commands before approving.
- **Editing** profiles include `/senior-engineer`, `/frontend-dev`, `/backend-dev` and `/docs-writer`. Editing requires confirmation and follows the current mode.
- **Create your own** with `/agents new`. Enter a command name and instructions, then choose **Save agent**. New profiles start read-only. Under **Manage agents** you can pin a CLI, model and supported effort, attach a skill, duplicate a profile or export it. Export pins the resolved model selection.
- **Reuse across projects** with the shared library in `~/.tria-cli/agents.json`. Project notes apply to direct and Parallel runs and stay out of exports. Existing skills and workflows take priority over matching profile names.
- **Chain specialists** with `/workflow new` → **Blank workflow** → **Add step**. Choose Senior QA, then Senior Engineer to hand findings to a fixer. Each step saves a copy of the selected profile and model. Later profile edits leave saved workflows unchanged.
- **Compare specialists** with **Compare two agents in Parallel** in `/agents` or `/parallel @senior-qa @reviewer Check release risks`. Use up to three distinct profiles, even with the same CLI. Parallel checks committed code only and excludes Custom Gateway.

## Parallel tasks

Open **`/parallel`** from the slash menu, Tools or Workflows. You can also start with `/parallel Refactor src/login.ts` to prefill the first task.

1. Enter a task, then pick the CLI, model and effort where supported. Start with `@senior-qa` to reuse its settings or override them for this run.
2. The first task stays in draft. Choose **Add another task**. Review becomes available after two tasks. Try “Update README.md” and “Add validation in src/login.ts”. You can reuse the same CLI with different models.
3. Select a task to change its files, folders or workload. **Review and run** shows which tasks will wait. Here the README update can run alongside the refactor. Validation waits and gets a copy of the refactor’s patch.
4. Confirm permissions, then explicitly select **Start**. In Manual, choose Plan or allow edits in temporary worktrees for this run. Review each resulting patch separately. Skipping a prerequisite also skips patches that depend on it.

**Scheduling is an estimate.** Tria extracts paths from task text. Three or more detected paths or words like “refactor” and “migrate” suggest a heavy task. Overlapping writes go heaviest first, with ties in entry order. Set project-relative paths explicitly for shared files or folders. Scopes guide scheduling and do not restrict file access. Unexpected overlaps trigger a warning when applying a second patch. Git checks each patch before application. Review `/diff` and run tests afterward.

**Compare the same task** with `/parallel @senior-qa @reviewer Check release readiness`. Each profile uses its pinned settings or your current selection. Change them under `/agents` → **Manage agents** → **CLI / model / effort**. Comparison lets you choose at most one patch.

**Parallel starts from the current Git commit.** Your repository needs at least one commit. Uncommitted edits, untracked files, and local dependencies outside Git won't be copied into the worktrees. A worktree separates file changes but does not sandbox commands.

## Build a repeatable workflow

Use `/workflow` to configure the default **Plan → Code → Review** sequence. You can use different agents at each stage or the same agent with different models.

Create a reusable command in three steps.

1. Open `/workflow new` and choose **Blank**, **Audit → Fix**, or **Plan → Code → Review**.
2. Give the workflow a name, such as `audit-fix`. Choose each step's instructions or skill, agent, model, and read or edit permissions.
3. Select **Save workflow**. Run your command from any project on this computer.

```text
/audit-fix Focus on the login flow and add a regression test
```

The audit passes its findings to the fixer. Tria asks before starting an editing step. Use `/workflows` to edit, duplicate, rename, or delete saved workflows. Changes to these definitions apply across projects. Referenced skills must be installed in the current project or your home skill directories.

### Conditional steps

For a ready-made loop choose **`/workflow new` → Audit → Fix → Verify**. A clean audit ends the workflow. If the audit finds issues, approve the fix and let the verifier check it. Remaining issues trigger one more fix and verification with a fresh edit approval.

Select a step and choose **After step** to stop on a clean or failing verdict, skip the next step, ask for a decision, or repeat the preceding step and check up to three extra times. Conditions use the agent’s reported verdict. If the verdict is missing or unclear, Tria asks you. Provider errors do not count as failed tests.

To share a definition, run these commands in your shell from the relevant project folders.

```sh
tria workflow export audit-fix > audit-fix.json
tria workflow import audit-fix.json
```

Review imported instructions and providers before running a shared workflow. Inside Tria, use `/workflow export audit-fix` or `/workflow import ./audit-fix.json`.

## Permissions and context

New projects start in **Manual**. Use **Shift+Tab** to cycle supported modes or `/mode` to choose one directly.

| Mode | Behavior |
| --- | --- |
| Manual | Review proposed file edits before Tria applies them. |
| Plan | Inspect the project with read-only restrictions. |
| Accept edits | Allow the provider to edit the workspace. |
| Auto | Use the provider's approval automation where available. |
| Full Access | Bypass native approval checks for one task after explicit confirmation. |

A workflow can display **read step** beside your selected mode. Direct edits stay restricted during that stage. Commands such as `npm test` may still request approval and can have side effects. Provider restrictions still apply. See the [provider permission table](docs/usage.md#interactive-sessions-in-08-beta).

- **Approvals.** Read the scope shown in the prompt. A session grant for `git status` covers `git status --short`. A different subcommand such as `git push` asks separately. Permanent grants match the exact command. Use `/permissions` to review or revoke grants.
- **Agent switches.** Tria shares recent conversation context, project notes, and relevant attachments with the selected provider. Handoffs are bounded. The next agent may need to reopen files or ask about older decisions.
- **Local storage.** Chat history, preferences, and workflow definitions live under `~/.tria-cli/`. Treat these files as private. Avoid running two Tria sessions in the same project at once.
- **Project rules.** Use `/rules` to manage project instructions. `TRIA.md` is shared with agents. Use `/ignore private/` to filter Tria's reads, project tree, and change previews. Native tools have their own filesystem permissions.

## Understand token usage

Run `/usage` to see how much quota remains for your active provider. The filled part of each bar is the percentage left. Reset times use your local clock. Use ↑/↓ or PgUp/PgDn to scroll.

Tria checks Antigravity with `agy usage --json` and Codex through its account API. Neither lookup sends a chat prompt. Daily, weekly and shorter windows appear only when reported. For Claude Code, Gemini CLI and Custom Gateway, check the native account tools. Use `/usage local` to skip provider lookups.

The footer tracks this session’s reported input, output and cache reads. Open `/usage` to compare requests and saved project chats. A single request can involve many model calls as tools run. The latest context window describes how much fits at once. Provider totals can differ from input plus output, and cache reads may already count toward input. A dash means the provider omitted a field.

- **Check what Tria adds** with `/usage`. Each new request shows task and added text in UTF-8 bytes, including any Manual edit instructions. Project rules, selected skills, workflow results and prior conversation can add text. Media, provider instructions and internal tool results are outside that measurement.
- **Get a warning** with `/budget 100000`. This project setting prompts before further requests once reported session input plus output reaches 80%. A running request or parallel batch can exceed the budget. Missing counts and failed requests may leave gaps. Use `/budget off` to disable it.
- **Control Antigravity defaults** with `/agy-context`. Native keeps your existing configuration. Minimal starts a fresh ACP thread with `--include-default-customizations=false` on compatible versions, leaving global settings alone. Provider instructions, project rules and tools can still add context. Use `/clear` for a fresh Tria conversation too.

## Paste long logs or code

Paste into the chat prompt. Tria folds blocks of at least five lines or 500 characters into a single item such as `[Pasted 120 lines]`. Enter sends the full text. Folding saves screen space.

- Use **Backspace** immediately after a block to remove it. Type instructions before or after the block.
- Type slash commands separately before pasting their arguments. A folded block starting with a slash is treated as text.

## Terminal controls

Type `/` for shortcuts or start typing any command from `/tools` directly. For example, `/mc` suggests `/mcp` and `/au` suggests `/auth`.

| Control | Action |
| --- | --- |
| **Tab** or `/` | Browse commands. Type a prefix to find saved workflows and skills. |
| **Wheel**, **↑/↓**, **PgUp/PgDn** | Scroll the chat. Arrows select choices in menus. |
| **Shift+↑/↓** | Recall earlier prompts or return to your draft. |
| **Drag over text** | Highlight text and release to copy. Use `/mouse select` for native selection and `/mouse` to switch back. |
| **Ctrl+C twice** or `/exit` | Quit Tria. Press Ctrl+C again within two seconds to confirm. Another key cancels. |
| **Ctrl+Y** or `/copy` | Copy the last answer or choose a question or full conversation. |
| **Ctrl+T** | Expand activity and inline diffs. |
| **Ctrl+O** then **Ctrl+E** | Toggle the session files pane and open the selected file. With an empty prompt, use **Ctrl+↑/↓** to change files. |
| **Ctrl+A** | Attach or remove media. Backspace on an empty draft removes the last attachment. |
| **Ctrl+R** | Start or finish dictation after voice setup. |
| **Ctrl+K** or `/tasks` | Inspect running tasks and stop an agent or background check. |
| **Esc** or `/stop` | Stop the current turn and pause the queue. Existing changes stay on disk. |
| **Ctrl+X** or `/next` | Stop the current turn and start the next queued prompt. |
| `/queue` | Remove, clear, or run queued prompts. |
| `/usage` | Check remaining quota and local counts. Use `/usage local` for counts only. |
| `/tools` or `/help` | Browse more tools or see the command list. |

### Chats and files

- `/new` and `/clear` start an empty chat and new provider threads. They preserve previous chats, usage totals, and files on disk.
- `/resume` reopens a saved chat. Use `/search login` to find one by name or content. `/detach` keeps the local conversation and starts fresh provider threads.
- `/changes` lists recorded changes for this chat. The files pane starts empty with each new chat. After a restart, resumed chats retain filenames while diff text and `/undo` history are unavailable.
- `/diff` shows tracked changes against Git HEAD, including earlier edits. `/checkpoint` snapshots tracked files, including excluded tracked files. `/undo` lets you review and restore a recent text change.
- `/editor` selects your editor. Use `/open path/to/file` to open an existing file directly.

## Optional setup

<details>
<summary>Dictation · English, አማርኛ and Apple speech recognition</summary>

Allow microphone access. On Windows and Linux install FFmpeg and whisper-cli on PATH and provide a local model. These optional tools and weights are separate downloads. Windows uses the first DirectShow audio input. Set `TRIA_MIC` to the device name to override it. Linux uses PulseAudio by default, or set `TRIA_MIC=alsa:default` for ALSA. On macOS install with the Swift compiler available.

Choose an engine with `/voice`. Press **Ctrl+R** to start, then **Ctrl+R** or **Enter** to append the transcript to your draft. **Esc** discards the recording. Review the text before sending.

- `/voice apple` uses Apple's on-device recognizer in the Mac system language. It needs Speech Recognition permission and stops after 55 seconds.
- `/voice en` uses local Whisper. On macOS install `whisper-cpp` with Homebrew. On all platforms place the [English small model](https://huggingface.co/ggerganov/whisper.cpp/blob/main/ggml-small.en-q5_1.bin) in `~/.tria-cli/voice/`.
- `/voice am` uses a local Amharic model. Download the pinned [Amharic Whisper Tiny weights](https://huggingface.co/b1n1yam/shook-tiny-amharic-stage2-polish/tree/4dc4d84b222a99a21ce71b5d9c41238df4c5d2e3) and [multilingual Whisper model](https://huggingface.co/ggerganov/whisper.cpp/blob/main/ggml-small-q5_1.bin). From the repository, run the converter with the downloaded files.

```sh
mkdir -p ~/.tria-cli/voice
python3 src/voice/convert_amharic.py model.safetensors ggml-small-q5_1.bin ~/.tria-cli/voice/ggml-amharic.bin
```

Whisper recordings are limited to two minutes. For custom paths, set `TRIA_WHISPER_CLI`, `TRIA_WHISPER_MODEL`, or `TRIA_WHISPER_AM_MODEL`. Tria remembers the engine per project.

</details>

<details>
<summary>MCP, prompt improvement, and RTK</summary>

- Use `/mcp` to manage native MCP connections and `/mcp test URL` to check tool discovery on a trusted HTTP endpoint. Listing tools may start configured servers.
- `/improve` can preview or automatically rewrite prompts. It uses an extra provider call.
- Use `/tree` to inspect the project. Tria includes a filtered tree on the first prompt of each new chat, including the first prompt after `/clear` or `/new`. `/clear files` only removes attachments. The tree is limited to 80 entries and four levels. For optional command compression on macOS, run `tria --rtk` or install with `TRIA_RTK=1 sh install.sh`. This can install RTK through Homebrew and change global CLI settings. Check reported savings with `/rtk`.

</details>

## Troubleshooting and updates

| Problem | What to try |
| --- | --- |
| No agents found | Run `/doctor` and check `command -v codex claude gemini agy` in the same shell. Tria needs executables on PATH. |
| A provider can’t resume a thread | Use `/detach` and retry with a new provider thread. |
| Parallel is missing local edits | Check `git status`. Agents start from the latest commit. |
| Auto has no effect on approvals | Use `/mode auto` for permissions. `/auto` controls audio routing. |
| The logo looks broken | Launch with `TRIA_LOGO=0 tria`. |

**Update** with `/update /path/to/extracted-release` from a trusted release folder. Restart Tria afterward.

**Uninstall** on Windows by removing the managed Tria releases and launcher under `%LOCALAPPDATA%\Tria` and its `bin` entry from your user PATH. On macOS and Linux remove `~/.local/bin/tria` and `~/.local/share/tria-terminal`. Your chat data, provider installations, fonts, editor preferences, and RTK settings remain.

## Development

```sh
npm ci
npm test
```

[Usage guide](docs/usage.md) · [Contributing](CONTRIBUTING.md) · [ISC license](LICENSE)
