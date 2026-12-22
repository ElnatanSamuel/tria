# Tria Desktop · developer preview

Open the macOS app and select **Try demo → Run demo**. The example proposes a change to a disposable file. Approve the plan, then deny or apply the edit. Review checks the actual sample file. Closing the worker removes that temporary project. No provider sign-in or quota is used by the demo.

The first launch offers a default harness (coding CLI), model and reasoning effort when a provider is installed. Tria remembers your choices, starts a fresh local chat and loads the selected provider’s model and effort options in the background. Opening an existing project restores its own preferences.

## Work in a project

Click **Open folder** or press **⌘O** on macOS or **Ctrl+O** on Windows and Linux. Choose a trusted project. The app starts a fresh chat and loads the same project preferences, history and saved workflows as the CLI. Use **Search** or `/resume` to reopen an earlier chat. Avoid editing the same chat simultaneously in two windows or in the terminal.

- Open **Settings** or type `/settings` for permission controls, provider sign-in, project rules, MCP, prompt improvement, RTK savings and other CLI preferences. Without a project, each new local chat gets a separate working folder in the app data directory. Use **Show chat files** in the chat header to find it. Reopening an older chat created before this feature retains its original shared folder. Only explicit folder actions open the project picker. Click the toggle below the logo to keep navigation icons visible while hiding sidebar labels.
- **Settings → Providers & Auth** checks sign-in once when the first workspace loads. Tria keeps status in memory for this window. Use **Refresh** after external account changes or finishing sign-in in Terminal. Log out affects the native CLI on this computer and asks for confirmation. Credentials supplied through external configuration must be managed at their source. An unavailable status means Tria could not verify the login.
- Type `/` to browse the command list. Enter `/tools` to jump to the utility commands in the composer. Type more letters to find tools, workflows, skills and agents. Arrow keys select, Tab completes and Enter runs the command. Use Shift+Enter for a newline.
- **Settings → Workflow defaults** chooses the provider, model and effort for planning, coding and review. **Use chat model** follows your current chat selection in the built-in workflow. New custom steps start with these choices. Previously saved workflows keep their own settings.
- **Settings → Chat context → Prompt improvement** or `/improve` controls optional rewrites. **Preview** lets you compare a rewrite with your original. **Always** uses the rewrite automatically. Both send your request to the rewrite model and use extra tokens. **Off** skips that step.
- Click **Workflows → New workflow** or type `/workflow new`. Start blank or use a template such as **Audit → Fix**. Choose the CLI, model and supported effort for each step. Select a step to edit its permissions or conditions. Save and invoke it as `/your-name optional task` from either interface.
- Open **Agents → Create agent** to define a reusable specialist profile. Senior QA is a built-in agent with instructions and read-only permissions. A skill is a reusable SKILL.md file that an agent or workflow step can use. Use `/parallel` for different tasks in separate Git worktrees.
- Use the composer to choose a CLI, model, effort and permission mode. Shift+Tab cycles supported modes. Review proposed edits and commands carefully. The changes panel follows the current chat. Open a file in your configured editor or use `/undo` to review a restore. **Undo** lets you select a turn and file. **Revert file** restores the selected file to its initial state across tracked edits in this run after confirmation. Reopening the app retains file paths but loses in-memory diffs and restore snapshots.
- Click **+** to upload up to four files. Select UTF-8 code or text files up to 128 KB each, or supported images and audio up to 20 MiB each. Text contents become part of the prompt. Paste an image or click its thumbnail to preview it. Use the × to remove an attachment before sending.
- Use the microphone or Ctrl+R for dictation. The composer shows audio levels, elapsed time and partial text when available. **Finish dictation** adds the transcript to your draft. **Cancel** discards the recording. Choose the engine and language in `/voice`. Microphone permissions and local speech dependencies still apply.
- **Usage** and `/usage` show this chat’s budget and recorded token counts by provider over seven calendar days. Percentages are shares of recorded usage. Opening Usage reads local records. Under **Account limits**, click **Check** for Codex or Antigravity to request remaining percentages and reset times from that CLI. For Claude Code, Tria shows recent limit information when the CLI includes it in a response. Use `/usage` inside Claude Code for its full account view.
- **Token warning per chat** sets a project preference that applies separately to each chat. For a 10,000-token target, Tria asks whether to continue before the next request once reported input plus output reaches 8,000. A running request can exceed the target. Set it to zero to turn warnings off.
- **Settings → Permissions → Add approval** saves a command with its exact arguments. Session approvals last until the workspace closes. Project approvals remain until revoked. Permission prompts can also offer broader session approvals, such as a program with any arguments. Review the scope before accepting.
- **Settings → Chat context** lets you pin up to five notes of 500 characters each to this chat. **Native** keeps your Antigravity preferences. **Minimal** asks Antigravity to skip its default customizations. Switching starts a fresh Antigravity thread within the same Tria chat. Tria still supplies project rules and pinned notes.
- **Settings → Project rules → Edit exclusions** starts with default patterns and any existing project exclusions. Add or remove lines, clear the list or restore the defaults, then save. Tria still protects private paths listed below the editor. Exclusions filter Tria’s file previews and context. Native CLIs have their own file permissions.
- **Settings → Tools & Diagnostics** contains Doctor and RTK. RTK reports command savings across the computer. **Manage RTK** shows detected provider integrations. **Configure RTK** lets you enable compression for a specific provider. RTK changes that provider’s user settings across projects, including terminal sessions outside Tria. Tria starts a new provider process on the next request. Reopen any separate terminal session of that provider to pick up the new configuration. On macOS with Homebrew, it can also install RTK. On other systems, install RTK first and click **Refresh**. Real prompts can send project context to providers and use paid quota.

## Desktop differences

Real projects use the CLI React controller and command registry through a private worker. Desktop renders its messages, questions, menus and approvals directly. The sample project runs a separate simulation. Terminal selection and mouse controls use the webview's native scrolling and text selection. Provider sign-in, provider installation and `/native` can open an external terminal. Linux needs `x-terminal-emulator` for those handoffs. Check `/doctor` after sign-in. The CLI installer and `/update` do not replace the desktop bundle. RTK remains optional. Prompt improvement can make an extra provider call when enabled.

## Build from source

Install Node 22.12+ with npm, stable Rust and the [Tauri platform prerequisites](https://v2.tauri.app/start/prerequisites/). From the repository root run:

```sh
npm ci
npm run build
cd desktop
npm ci
npm test
npm run package -- --debug --bundles app
```

The last line targets macOS. The app appears in `src-tauri/target/debug/bundle/macos/`. Use `npm run package -- --debug --no-bundle` for native compile checks on other systems. The root build produces the Linux and Windows guard helpers. Build on the target OS and architecture. Run `npm run dev` for a development window. After building, `node ui-smoke.mjs` exercises the demo and real project menus in headless Google Chrome through a test-only host bridge. The project tests use a temporary home directory and a local Codex protocol fixture.

The Rust host owns folder selection and starts one bundled Node worker at a time. The worker uses the shared Tria workflow engine and communicates over private pipes. No server is required. The app is a local development build, not signed for distribution or notarized. See [the implementation plan](../docs/desktop-plan.md).
