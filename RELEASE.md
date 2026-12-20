# Tria 0.8.0-beta.2

This cross-platform preview includes a native Windows launcher, Linux and Windows desktop integrations and optional FFmpeg capture for Whisper. Native CI covers installation and automated tests on Windows, Linux and macOS. Live provider and hardware testing remains separate. Install with `node install.mjs` in the extracted source directory. Run `tria --doctor` from a trusted project. The native MCP checks can start configured servers. Read [the usage guide](docs/usage.md) before enabling direct writes.

## Saved workflows

Use `/workflow new` to turn a sequence of skills and instructions into a slash command. Try the Audit → Fix starter. Each step has its own agent and model. Tria asks before each editing stage.

## What changed

- Required planning and implementation stages cannot be skipped after a rate limit. Switching to a custom gateway checks consent, and queued prompts do not inherit one-shot Full access.
- Manual mode supports multiple replacements in one file, file creation, renaming and deletion. Tria checks the original contents again after approval.
- Ctrl+T expands captured diffs. Ctrl+E opens the selected file. Use `/editor` to choose an editor.
- `/changes`, `/undo`, `/doctor`, `/mcp test URL`, `/search`, `/rename`, `/export`, `/delete` and `/update` are available in chat.
- The installer tests a staged copy before switching versions. RTK setup and prompt improvement are optional. The browser terminal and Custom Gateway are experimental.

## Beta limits

Manual mode depends on the provider returning a usable proposal. Direct CLI permissions and MCP behavior vary by provider. The live test uses a disposable one-file project. Codex, Antigravity and the Claude adapter passed this test on the development Mac. Claude used the existing gateway configuration. The separate Custom Gateway route timed out or returned an unusable proposal. Gemini was unavailable. See [the platform checks](docs/testing.md) for current coverage.

Local change tracking is bounded and may include concurrent edits. Use a separate checkout and keep backups. Selective undo covers individual captured text files from the last eight changed turns while Tria is running. Restarting discards undo snapshots. `/update` uses a local release folder and does not download releases.
