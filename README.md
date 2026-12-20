<p align="center"><img src="assets/tria.png" width="340" alt="Tria"></p>

# Tria

Run **Codex, Claude Code, Gemini CLI, and Antigravity** in one terminal. Switch agents during a conversation, pass work from one agent to the next, or compare several solutions to the same problem.

**Public beta · macOS and Linux · Node.js 22+**

[Install](#install) · [Parallel](#compare-solutions-with-parallel) · [Workflows](#build-a-repeatable-workflow) · [Shortcuts](#terminal-controls) · [Usage guide](docs/usage.md)

## Choose how to work

| Goal | Try this in Tria | What happens |
| --- | --- | --- |
| Get a second opinion | `/agent` | Switch providers and carry recent context into the next turn. |
| Have one agent plan, another implement, and a third review | `/workflow Fix the failing login test` | Each stage builds on the previous result. You approve the plan before coding. |
| Compare independent fixes | `/parallel Fix the failing login test` | Each agent starts from the same Git commit. Review their results and choose one patch or discard them all. |
| Reuse an audit and repair process | `/workflow new` | Choose **Audit → Fix**, configure the steps, and save your own slash command. |

Tria runs locally and uses the coding CLIs you sign in to. Each provider's permissions, billing, usage limits, and data policies still apply.

## Install

You need [Node.js 22 or later](https://nodejs.org/) with npm. Parallel and Git checkpoints also require Git.

Run these commands from the extracted release or repository folder.

```sh
node --version
sh install.sh
```

The installer builds Tria, runs the tests, and creates `~/.local/bin/tria`. It also installs [Noto Serif Ethiopic](src/fonts/OFL.txt) for your account and adds Ethiopic fallback fonts to existing VS Code user settings. To skip font setup, use `TRIA_FONTS=0 sh install.sh` instead.

Open a trusted project folder and launch Tria.

```sh
cd /path/to/your/project
~/.local/bin/tria
```

<details>
<summary>Use the shorter <code>tria</code> command</summary>

If `command -v tria` prints nothing, add the following line to your shell startup file, such as `~/.zshrc` or `~/.bashrc`, then reopen your terminal.

```sh
export PATH="$HOME/.local/bin:$PATH"
```

</details>

### First session

1. Run `/doctor` to check which providers Tria can find. Use `/auth` to sign in. Tria can offer to install Codex or Claude Code if missing.
2. Choose an agent with `/agent`, a model with `/models`, and a reasoning level with `/effort` where supported.
3. Try a question such as **Where does this project validate a login request?** Press **Ctrl+T** to inspect tool activity.
4. Use `/handoff` to see the project record before switching agents. Pin important constraints with `/context Keep the public API unchanged`.

**Each launch opens a fresh chat.** Your agent, model, effort, and permission mode are saved per project. Full Access expires after one task. Custom Gateway requires explicit selection.

## Compare solutions with Parallel

Press **Tab** and choose **/parallel**. You can also find it in the **/** picker, **/tools**, and **/workflow** menus. Enter a task when prompted, or send it directly.

```text
/parallel Fix the failing login test and explain why it failed
```

1. **Choose permissions.** If you're in Manual, choose **Plan** for independent reviews or **Accept edits** for proposed patches. This choice applies only to this run. Parallel cannot pause for every individual edit.
2. **Check the lineup.** Tria lists up to three compatible installed agents and their models before you confirm. Custom Gateway is excluded. Each agent uses its own quota.
3. **Compare the results.** Agents run concurrently in separate temporary Git worktrees. In an editing run, choose one patch to apply to your working tree or discard all patches. Plan runs are review-only.
4. **Verify the change.** Check `/diff` and run your project's tests before committing.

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

## Terminal controls

| Control | Action |
| --- | --- |
| **Tab** or `/` | Browse commands. Type a prefix to find saved workflows and skills. |
| **Wheel**, **↑/↓**, **PgUp/PgDn** | Scroll the chat. Arrows select choices in menus. |
| **Shift+↑/↓** | Recall earlier prompts or return to your draft. |
| **Drag over text** | Highlight text and release to copy. Use `/mouse select` for native selection and `/mouse` to switch back. |
| **Ctrl+Y** or `/copy` | Copy the last answer or choose a question or full conversation. |
| **Ctrl+T** | Expand activity and inline diffs. |
| **Ctrl+O** then **Ctrl+E** | Toggle the session files pane and open the selected file. With an empty prompt, use **Ctrl+↑/↓** to change files. |
| **Ctrl+A** | Attach or remove media. Backspace on an empty draft removes the last attachment. |
| **Ctrl+R** | Start or finish dictation on macOS. |
| **Ctrl+K** or `/tasks` | Inspect running tasks and stop an agent or background check. |
| **Esc** or `/stop` | Stop the current turn and pause the queue. Existing changes stay on disk. |
| **Ctrl+X** or `/next` | Stop the current turn and start the next queued prompt. |
| `/queue` | Remove, clear, or run queued prompts. |
| `/usage` | Check reported token usage and available provider limits. |
| `/tools` or `/help` | Browse more tools or see the command list. |

### Chats and files

- `/new` and `/clear` start an empty chat and new provider threads. They preserve previous chats, usage totals, and files on disk.
- `/resume` reopens a saved chat. Use `/search login` to find one by name or content. `/detach` keeps the local conversation and starts fresh provider threads.
- `/changes` lists recorded changes for this chat. The files pane starts empty with each new chat. After a restart, resumed chats retain filenames while diff text and `/undo` history are unavailable.
- `/diff` shows tracked changes against Git HEAD, including earlier edits. `/checkpoint` snapshots tracked files, including excluded tracked files. `/undo` lets you review and restore a recent text change.
- `/editor` selects your editor. Use `/open path/to/file` to open an existing file directly.

## Optional setup

<details>
<summary>Dictation on macOS · Apple, English Whisper, and አማርኛ</summary>

Install with the Swift compiler available and allow microphone access. Choose an engine with `/voice`. Press **Ctrl+R** to start, then **Ctrl+R** or **Enter** to append the transcript to your draft. **Esc** discards the recording. Review the text before sending.

- `/voice apple` uses Apple's on-device recognizer in the Mac system language. It needs Speech Recognition permission and stops after 55 seconds.
- `/voice en` uses local Whisper. Install `whisper-cpp` with Homebrew and place the [English small model](https://huggingface.co/ggerganov/whisper.cpp/blob/main/ggml-small.en-q5_1.bin) in `~/.tria-cli/voice/`.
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
- Tria includes a compact project tree on the first turn and skips common generated files. For optional command compression on macOS, run `tria --rtk` or install with `TRIA_RTK=1 sh install.sh`. This can install RTK through Homebrew and change global CLI settings. Check reported savings with `/rtk`.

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

**Uninstall** by removing `~/.local/bin/tria` and `~/.local/share/tria-terminal`. Your chat data, provider installations, fonts, editor preferences, and RTK settings remain.

## Development

```sh
npm ci
npm test
```

[Usage guide](docs/usage.md) · [Contributing](CONTRIBUTING.md) · [ISC license](LICENSE)
