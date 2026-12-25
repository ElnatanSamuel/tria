# Development

Use Node 22 or newer. Run npm ci, npm test, then node tria.mjs in a disposable project. Use npm run format before committing. The source checkout generates five ignored ES modules from JSX. Do not hand-edit those outputs.

- tria.jsx handles the terminal session and slash dispatcher. Chat.jsx, Prompt.jsx and Dashboard.jsx render input and reports. menus.mjs owns setup dialogs.
- workflow.mjs sequences stages. prompts.mjs builds bounded context. engines.mjs adapts provider events. profiles.mjs and setup.mjs isolate environment and login behavior.
- project.mjs handles file exclusions. tools.mjs contains command metadata, skills and MCP adapters. media.mjs owns temporary files.
- usage.mjs aggregates local counts. store.mjs persists per-folder state. window.mjs hosts the optional loopback terminal.

Use simulated commands in tests. Never commit keys, transcripts or account data. Check both normal and canceled turns, missing CLIs and quota reports. Test macOS-specific changes on a Mac. Package publication is disabled by default.

- Dialog.jsx renders interactive requests. interaction.mjs maps provider modes and question payloads. codex-turn.mjs implements one app-server turn. interaction.test.mjs uses local test processes and does not need provider credentials.

## Brand and startup checks

The README uses the SVG mark in desktop/src/logo.svg. brand.mjs contains the four-line Unicode version for terminals. Keep the mark within ten columns. Verify launch at 80 and 40 columns, with TRIA_LOGO=0, and after /clear. The terminal must not need a graphics protocol, network access or a PNG decoder.
