## Interactive sessions in 0.8 beta

Start in a trusted project with `tria`. Run `/agent`, then `/mode`. New projects start in Manual. Tria saves the selected mode per project across restarts and chat changes. Full access expires after one task and is never restored. Gemini CLI uses Manual when Auto is unavailable. `/auto` is still the audio routing toggle. Use `/mode auto` for provider approval automation.

| Permission choice | Codex | Claude Code and optional Custom Gateway | Gemini CLI | Antigravity |
| --- | --- | --- | --- | --- |
| Manual | Approve each edit | Approve each edit | Approve each edit | Approve each edit |
| Plan | Read-only, no elevation | Plan | Plan | plan |
| Accept edits | Workspace write with on-request approval | acceptEdits | auto_edit | accept-edits |
| Auto | Workspace write with auto_review | auto, if eligible | Unavailable | auto |
| Full access | No sandbox, never ask | bypassPermissions | yolo | skip permissions |

Provider policies, installed versions, CLI settings and trusted tools still apply. An unsupported configuration can fail. No retry under weaker permissions. Full access removes safeguards for one submitted task, including its coding stage, after explicit confirmation. Use only in a disposable isolated environment. In Manual mode Tria asks the provider to inspect in Plan mode and propose exact text replacements, groups of replacements, new files, renames or deletions. Each proposed operation requires confirmation. A group of related replacements for one file is reviewed together. Tria shows each proposed change and asks before writing. Unsupported proposals are skipped. Use Accept edits for direct tool-driven implementation. Plan, review and rewrite roles use restricted modes. See [read-only requirements](../README.md#read-only-requirements) for platform restrictions.

Choose a stage in `/workflow`, then choose its agent and model. You can reuse an agent with a different model for every stage.

In terminals with OSC 8 hyperlink support, Cmd-click a file in tool activity, attachments or the files pane. Set `TRIA_IDE` to `code`, `cursor`, `zed` or `system` to override automatic selection. Local change previews sample up to 3,000 entries and 8 MiB of text, skipping ignored files and files above 128 KiB. Concurrent external edits can also appear.

### Ask, decide, continue

Codex uses app-server over stdio. Claude Code uses bidirectional stream-json. When supported native requests arrive, use the arrows and Enter. Multi-select toggles each item, then choose Done. Select custom input when offered. Questions in one batch return together. Esc cancels the task. Choose the approval scope shown for each tool. Codex also supports basic non-secret MCP form requests with a final confirmation. URL/credential flows and unsupported forms stay outside this UI. Do not enter passwords or keys into the chat or forms.

Ordinary text questions stay chat messages. Antigravity uses its interactive ACP session to request one-time approvals. Gemini headless commands cannot show these same native dialogs. For an existing Google chat, /native opens the matching saved conversation in the installed CLI for interactive prompts. Exit it to return. Native-only messages and usage do not get copied to other agents. If a headless request never produced a successful turn there may be no saved ID to open.

### Plan first

- /plan followed by a task generates and saves a plan with the configured planner. /mode plan makes this the default for regular prompts.
- /team followed by a task pauses after planning. Choose Save for later, Approve and continue, or Reject plan. The first option is the default. Cancelling also leaves a saved plan. Successful implementation clears it.
- /approve displays the saved plan and asks before running the currently selected workflow coder and reviewer. Leave Plan mode before approving. Reattach any required files after restarting. Check the project for changes before approving an older plan. /reject discards the pending plan without deleting the transcript.
- Approval gates Tria's transition into coding. It cannot undo side effects of third-party tools.

### Resume

Every new launch starts an empty chat. Use /resume to explicitly reopen a saved conversation. The files pane tracks text changes in the current conversation. Reopened chats retain recorded filenames, while diff contents stay in memory only. /clear resets the conversation, including native thread references, even across restart. Earlier chats remain in /resume. Usage totals and provider quotas do not reset. /resume switches chats. /sessions lists native IDs returned by the CLIs. Each chat keeps separate provider sessions by agent, model selection and role, except the prompt editor. Only successful turns that report an ID can resume. Native sessions receive recent intervening context. Switch to the same provider and model to continue its thread. If the provider has removed a thread, use /detach to forget all native IDs in this chat while keeping the local history. /new starts an empty chat. Older 0.5 chats have only local history until new turns create native sessions. The Custom Gateway profile always requires explicit selection.

## Daily use

Type / to browse immediately. Use ↑ and ↓ to move, type to filter, Enter to select and Esc to dismiss. Escape clears a draft, dismisses a menu or requests cancellation. Stopping cannot undo edits.

| Command | Action |
| --- | --- |
| /agent and /models | Choose an agent, alias, discovered model or custom ID. /models default clears the override. |
| /usage | Inspect local session, project and request counts, context window and prompt bytes. Codex and Antigravity quota bars show remaining percentages and local reset times. Use /usage local to skip the account check. |
| /budget 100000 | Warn at 80% of reported session input plus output. Use /budget off to disable. |
| /agy-context | Choose Native defaults or Minimal for new Antigravity ACP threads. |
| /tree and /ignore private/ | Show up to 80 entries, four levels deep. Append a pattern to .triaignore. Edit that file to remove patterns. |
| /rules | Read or edit AGENTS.md, CLAUDE.md, GEMINI.md or TRIA.md. Only TRIA.md is explicitly shared by Tria. |
| /skills | Discover SKILL.md in project or home .tria/skills, .agents/skills, .claude/skills, .codex/skills and .gemini/skills. Run /name with arguments. Trusted Markdown is included as text. |
| /mcp | List or configure native servers. Example syntax: /mcp add docs https://example.org/mcp. Confirm scope with your CLI. Listing may start configured services. Authenticate in the native client. |
| /workflow | Set separate plan, code and review agents and models. Run with /workflow TASK or /team TASK. |
| /improve | Choose an editor model and Off, Preview or Always. One additional call per request. Preview can accept, keep the original or cancel. Always uses the rewrite alone unless certain literal details disappear. Check critical constraints yourself. |
| /new and /resume | Start fresh or reopen a project conversation. |
| /context | View notes. Follow with text to replace them, or use /context clear. |
| Ctrl+V and /attach | Queue a Mac clipboard image or choose a file. /clear files removes pending files. |
| /diff | Show visible tracked changes against HEAD. |
| /fonts | Install the optional Ethiopic font and configure VS Code terminal fallbacks for this user after confirmation. |
| /exit | Quit. |

Audio uses a project file and a Google agent with media read support. /auto toggles Google audio routing for solo tasks. File type support depends on model and CLI.

## Boundaries

Tria filters its own tree, attachment selection, rule and skill reads and tracked diff using root .gitignore, .triaignore and built-in exclusions including .env, *.pem and *.key. This is not a sandbox. Native agents, shell commands, hooks, server tools and project configuration can access other files. Use an isolated checkout without sensitive data when access must be impossible. Ignore rules are not retroactive. Do not put credentials in prompts or patterns.

History and notes are plain text in ~/.tria-cli. A new agent receives shared rules, notes, recent context and pending attachments. The editor receives the request text without explicit chat history or files. Native tools can still see project context. Workflow stages can use different providers. Review and plan ask for no edits. Permissions vary by CLI. Verify account terms, permissions, routing and costs before enabling automation.

Use /claude to follow the Claude Code executable on PATH. Tria inherits its exported environment and settings files. /free uses that same configuration and requires a detected custom endpoint. Tria cannot verify the gateway operator. You must confirm the gateway before sharing a chat. Verify the destination and use only the gateway’s own authorized credentials. Do not send subscription credentials to a gateway. Shell aliases and functions are not inherited. After changing configuration, restart Tria from a fresh shell and use /new for a separate conversation. Use /auth claude only for standard Claude Code sign-in.

## Git snapshots

Run /checkpoint (alias /snapshot) in a Git repository with a commit and configured Git identity. Tria records tracked files under a local refs/tria reference. It leaves the working tree and staging area unchanged. No automatic rollback occurs. Untracked files and unsaved editor buffers are excluded. Tracked files matching .triaignore are included.

List snapshots with `git for-each-ref --sort=-refname --format='%(refname)' refs/tria/`. From the repo root, replace REF and PATH below. Inspect first. Restore overwrites the working copy of the specified file, so save any newer edits first.

    git diff REF -- PATH
    git restore --source=REF --worktree -- PATH

### Beta commands and limits

- `/doctor` or `tria --doctor` checks versions, relevant CLI flags, sign-in signals and MCP listings. Listing native servers can start them. A reported login does not guarantee model access.
- `/mcp test URL` connects to an HTTP endpoint, initializes MCP and lists tools without invoking them. Use trusted URLs. Authentication and stdio setup stay in the native CLI. Try `node tests/mcp-probe.mjs` in another shell and `/mcp test http://127.0.0.1:8765/mcp`.
- `/changes` lists observed project changes by task. `/undo` lets you select a turn and file, inspect the proposed restoration and confirm. Copies stay in memory for the last eight changed turns in the running chat. The same size and ignore limits as local previews apply. Renames appear as two paths. Other processes can change files during a task. Check the preview carefully. A subsequent edit prevents restoration.
- Use Ctrl+T to expand captured diff lines. Ctrl+E opens a selected file from Ctrl+O, a pending attachment or the most recent edited or read file. Use `/open PATH` for another file. `/editor` stores the project preference. Link support varies by terminal.
- `/rename NAME`, `/search TEXT`, `/export [PATH]` and `/delete` manage saved local conversations. Export writes a new Markdown file. Delete leaves native CLI history intact.
- `/update` rebuilds the last local source directory. Pass a trusted extracted release directory to switch versions. It runs that directory’s install script after confirmation. Restart after installation. No remote release feed is configured.
- `node tests/live.mjs codex claude agy gemini free` runs optional synthetic coding checks in temporary folders. It consumes provider quota. Missing CLIs are skipped. Set `TRIA_LIVE_GATEWAY=1` to include configured Claude gateway routes.

### Custom workflows

Open `/workflow new` and choose Blank, Audit → Fix or Plan → Code → Review. Pick an agent and model for each step. In the step list, choose a row to change its skill, instructions, permissions or position. Select **Save workflow** to register the slash command across projects on this computer.

Audit → Fix uses `/ponytail-audit` if installed and otherwise starts with written audit instructions. Save the starter as `/audit-fix`, then try `/audit-fix focus on tests in src/ui`. The first step reads the project. Tria passes the findings to the fixer and asks before starting the edit step. Manual mode still asks before applying each proposal. Plan mode stops before the first editing step.

Each step sees the task, project context, attachments and up to 32,000 characters of prior step results. Choose providers you trust with that information. Saved workflows use fresh provider threads. Editing steps require confirmation. A missing skill or provider stops the run.

Use `/workflows` to run, edit, reorder, rename, duplicate or remove saved commands. `/roles` still configures the default pipeline and `/workflow TASK` still runs it.

### Selecting and copying

Drag across a question or answer to highlight the text. Releasing copies it to the clipboard. The wheel scrolls chat. Up and Down or Page Up and Page Down scroll chat. Shift+Up and Shift+Down recall previous prompts. For native highlighting and Cmd+C, use `/mouse select`. Use `/mouse` to return to drag-to-copy. Tria uses the dark palette.

Approving a simple grep search for a task covers other grep searches during that task. Session permission lasts until Tria exits or you revoke it in `/permissions`. Session approvals apply to the displayed program or subcommand with different arguments. For example, approving `ls src` covers `ls -la tests`, and approving `npm run build` covers that script with different arguments. Other scripts need separate approval. Interpret the any-arguments option broadly, including flags and other file paths. Commands with redirects, pipelines or shell substitutions require their own approval. Permanent rules match the exact command.

Ctrl+Y copies the last completed answer. `/copy` offers the last question, last answer or entire saved conversation. The direct commands are `/copy question`, `/copy answer`, and `/copy all`. Linux needs wl-copy, xclip or xsel for these shortcuts.

Agent, model and effort selections save immediately under `~/.tria-cli/preferences/`, independently of chat history. New folders inherit native agent and model defaults. Existing folders keep their own choices. The Custom Gateway still requires explicit selection. Antigravity requires an install with `agy acp`. Commands that need permission show Deny and Allow once. Run /doctor to test local read-only enforcement.

### Reasoning effort

Use `/effort` to see the choices for the selected provider and model. Use `/effort high` to choose a specific level or `/effort default` to clear the override. The model picker also offers effort when available. Choices are saved per project, agent and model. Changing effort uses a separate native thread while retaining Tria’s local history.

Each workflow step can choose its own effort after choosing a model. For the default pipeline you can also use `/role plan codex MODEL_ID high`. A fallback to another provider clears the override for that step.

Codex reports supported levels per model. Antigravity exposes thinking levels with its model variants. Claude, Custom Gateway and Gemini use the installed CLI’s advertised effort flag when present. Individual models and gateways can reject a CLI option. Reset to provider default if needed.

### Live activity

Chat and workflow stages show one current action with a per-stage timer. Ctrl+T expands earlier actions and available provider progress summaries. Use Page Up and Page Down to scroll and Ctrl+T to collapse. File changes retain inline diff previews. Thinking is a status indicator when a CLI provides no public summary. Tria does not request narration or send activity history to the next model. Saved chats retain tool labels and paths. Progress summaries and diff contents stay in memory.
