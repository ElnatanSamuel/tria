# Tria Desktop · developer preview

Open the macOS app and select **Try demo → Run demo**. The example proposes a change to a disposable file. Approve the plan, then deny or apply the edit. Review checks the actual sample file. Closing the worker removes that temporary project. No provider sign-in or quota is used by the demo.

## Work in a project

Click **Open folder** or press **⌘O** on macOS or **Ctrl+O** on Windows and Linux. Choose a trusted project. The app starts a fresh chat and loads the same project preferences, history and saved workflows as the CLI. Use **Search** or `/resume` to reopen an earlier chat. Avoid editing the same chat simultaneously in two windows or in the terminal.

- Open **Settings** or type `/tools` for permission controls, provider sign-in, project rules, MCP, prompt improvement, RTK savings and other CLI preferences. Without a project, commands use a separate Local chats workspace in the app data directory. Only explicit folder actions open the project picker. Click the toggle below the logo to keep navigation icons visible while hiding sidebar labels.
- Type `/` to browse common commands. Type more letters to find tools, workflows, skills and agents. Arrow keys select, Tab completes and Enter runs the command. Use Shift+Enter for a newline.
- Click **Workflows → Create workflow** or type `/workflow new`. Start blank or use a template such as **Audit → Fix**. Choose the CLI, model and supported effort for each step. Select a step to edit its permissions or conditions. Save and invoke it as `/your-name optional task` from either interface.
- Use **Agents** to build a specialist or run one. Use `/parallel` for different tasks in separate Git worktrees.
- Use the composer to choose a CLI, model, effort and permission mode. Shift+Tab cycles supported modes. Review proposed edits and commands carefully. The changes panel follows the current chat. Open a file in your configured editor or use `/undo` to review a restore. Resumed chats can have paths without diff contents.
- Use the microphone or Ctrl+R for dictation. Choose the engine and language in `/voice`. Microphone permissions and local speech dependencies still apply.
- `/usage local` shows token counts without account lookups. `/doctor` checks the local installation. Real prompts can send project context to providers and use paid quota.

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
