# Tria project index

Tria 0.8.0-beta.2 runs on Node.js 22+. Start with [tria.jsx](src/ui/tria.jsx), the React and Ink terminal entry point. `npm run build` compiles JSX and copies modules into dist. The tria command runs dist/ui/tria.mjs. `npm test` rebuilds and runs both test suites.

[Overview](README.md) · [Usage](docs/usage.md) · [Package scripts](package.json) · [CI](.github/workflows/test.yml)

## Terminal interface

File | Lines | Exports or main functions
---|---:|---
[Chat.jsx](src/ui/Chat.jsx) | 223 | Message, Status, FilesPane
[Dialog.jsx](src/ui/Dialog.jsx) | 48 | Dialog
[Prompt.jsx](src/ui/Prompt.jsx) | 115 | Prompt
[links.mjs](src/ui/links.mjs) | 95 | fileLink, activityDetail, userMessage, linkMarkdown, openEditor
[menus.mjs](src/ui/menus.mjs) | 153 | createMenus
[transcript.mjs](src/ui/transcript.mjs) | 104 | transcript
[tria.jsx](src/ui/tria.jsx) | 1658 | format, historyOf, App
[workflows.mjs](src/ui/workflows.mjs) | 328 | validName, prepareFlow, workflowMenu

## Provider integration

File | Lines | Exports or main functions
---|---:|---
[account.mjs](src/agents/account.mjs) | 49 | account
[activity.mjs](src/agents/activity.mjs) | 169 | agyLaunch, launch, preview, watchChanges
[codex-turn.mjs](src/agents/codex-turn.mjs) | 254 | codexReply, codexTurn
[engines.mjs](src/agents/engines.mjs) | 529 | agents, installed, refreshProviders, exec, limits, models, attach, request, toolStep, run, meter
[interaction.mjs](src/agents/interaction.mjs) | 197 | modes, supported, effective, cliFlags, codexPolicy, questions, permission, claudeControl, mcpForm
[manual.mjs](src/agents/manual.mjs) | 152 | manualPrompt, inspect, approveEdits
[profiles.mjs](src/agents/profiles.mjs) | 65 | root, claudeRoute, gatewayConfigured, envFor
[providers.mjs](src/agents/providers.mjs) | 64 | providers, detect, includeLocalProviders, installProvider
[setup.mjs](src/agents/setup.mjs) | 41 | authenticate, hasRtk, openGoogle

## Shared logic and state

File | Lines | Exports or main functions
---|---:|---
[brand.mjs](src/core/brand.mjs) | 10 | knot, showKnot
[changes.mjs](src/core/changes.mjs) | 74 | beginChanges, undo
[checkpoint.mjs](src/core/checkpoint.mjs) | 14 | checkpoint
[controls.mjs](src/core/controls.mjs) | 50 | primary, cycle, stopGroup, slashMatches, moveSelection, queuedAccess
[diagnostics.mjs](src/core/diagnostics.mjs) | 181 | advice, doctor, testMcp
[media.mjs](src/core/media.mjs) | 69 | spool, discard, receive, paste, forAgent
[project.mjs](src/core/project.mjs) | 83 | policyFile, exclude, policy, tree
[prompts.mjs](src/core/prompts.mjs) | 67 | promptFor, preserveDetails
[store.mjs](src/core/store.mjs) | 21 | openProject
[tools.mjs](src/core/tools.mjs) | 155 | themes, commands, settingsCommands, roles, rules, readDoc, skills, mcpArgs, mcp, stages
[update.mjs](src/core/update.mjs) | 42 | updateInstall
[usage.mjs](src/core/usage.mjs) | 48 | usageSummary, usageLine
[workflow.mjs](src/core/workflow.mjs) | 257 | isLimitError, nativeKey, runWorkflow

## Tests

File | Lines | Exports or main functions
---|---:|---
[interaction.test.mjs](tests/interaction.test.mjs) | 780 | answers, fixture, send
[live.mjs](tests/live.mjs) | 90 | —
[mcp-probe.mjs](tests/mcp-probe.mjs) | 70 | —
[test-sandbox.mjs](tests/test-sandbox.mjs) | 18 | —
[tests.mjs](tests/tests.mjs) | 303 | —
