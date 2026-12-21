# Tria Desktop implementation plan

**Proposed release order** — macOS private alpha on Apple silicon, signed macOS beta, then Windows and Linux previews as each passes its release checks. Build and test the shared desktop implementation on all three operating systems from the first milestone. Keep the standalone CLI available throughout.

## First release goal

Open an existing project from Finder, choose a signed-in coding CLI, ask for a change, inspect the proposed edit, approve it, run a check and review the result. Switch to another available CLI for a second opinion without retyping the task. One installed provider must be enough to complete the first task.

The first demo should prove that declining an edit leaves the file unchanged and that closing a window cannot silently approve pending work.

## Interface

Use a single dark interface with familiar desktop controls, selectable text and ordinary scrolling. Keep slash commands and keyboard shortcuts. Use “CLI” for the provider tool, “model” for the selected model, and “specialist” for a saved role.

| Area | Behavior |
|---|---|
| Sidebar | Open folder, recent projects, new chat, search and explicitly resume saved chats. Show running tasks and pending approvals beside the owning project. |
| Conversation | Render Markdown, code, links and streamed replies. Show one current action per active task. Expand for provider-reported activity, commands and results. |
| Changes panel | List only files captured in this chat. Show inline or side-by-side diffs as edits finish, open files in the selected editor and distinguish proposed changes from applied ones. |
| Composer | CLI, model, effort and mode controls, slash autocomplete, image drop, removable attachments, folded pastes and a visible queue. Use Shift+Tab to cycle supported modes. |
| Approval panel | Show the affected file or complete command, working directory, scope and consequences. Focus the panel without treating a previous Enter press as approval. Keep the conversation scrollable. |
| Usage | Show provider-reported quota windows, resets, local token counts and budget warnings. Mark missing values as unknown. |

Use native copy, paste and file dialogs. Preserve macOS Command shortcuts and Windows/Linux Control shortcuts. Make the sidebar and changes panel collapsible. Start with one project per window.

## Architecture

Use **Tauri 2, React, TypeScript and Vite** for Desktop. Retain the existing Node engine and React/Ink terminal. Validate packaging and CLI discovery in a small prototype before committing to the full UI.

```text
Tria CLI (Ink) ─────────────────────────┐
                                        │
Tria Desktop (React)                    │
       │ typed requests and events      │
       ▼                                ▼
Tauri host ── private stdio ──► Node worker ──► shared Tria engine
                                                      │
                                native provider CLIs, Git, project state
```

The CLI imports the shared engine directly. Desktop runs that same engine in a worker supervised by the native host. The provider CLIs remain separate, user-installed tools. A desktop install should include its own compatible Node runtime. It must work without a global Tria installation or a development environment.

### Repository changes

| Location | Work |
|---|---|
| [src/ui/tria.jsx](../src/ui/tria.jsx) | Move session lifecycle, turn execution, routing, approvals and queue handling out of the Ink component in small increments. Leave terminal input and rendering in Ink. |
| [src/core](../src/core) | Add a session controller and shared command registry. Reuse workflow, parallel, progress, usage, preferences and change tracking. |
| [src/agents](../src/agents) | Keep provider adapters, permission checks and native guards in one place. Abstract interactive authentication and native handoff away from inherited terminal input. |
| Proposed `src/worker/` | Implement the versioned request and event protocol, cancellation, shutdown, redaction and worker health checks. |
| Proposed `desktop/src/` | React views, typed client, event reducer, keyboard handling and accessibility tests. |
| Proposed `desktop/src-tauri/` | Native dialogs, project selection, worker lifecycle, trusted resource paths, package configuration and OS integrations. |
| Proposed `.github/workflows/desktop.yml` | Native build and smoke-test matrix, isolated from CLI distribution. |

Keep Desktop dependencies in a separate package. Running the existing CLI installer must not require Rust, Tauri or a webview toolchain.

### Worker and permission boundaries

- Start one worker per open project with its working directory fixed before imports. Existing project storage, file policy and Git operations depend on the current directory. Never switch a shared process between projects.
- Use private stdin/stdout with framed JSON messages. Reserve stdout for protocol messages. Route diagnostic logs to redacted stderr. No local HTTP server or publicly reachable control port.
- Start with a version handshake and a capability list. Include project, session, turn and request identifiers plus an event sequence number. Batch text deltas while delivering approvals and completion immediately.
- Support requests such as `turn.start`, `turn.cancel`, `approval.resolve`, `queue.remove`, `session.resume` and `usage.read`. Events include `message.delta`, `activity.changed`, `diff.ready`, `approval.required`, `usage.updated`, `turn.failed` and `turn.finished`.
- Scope every approval to a live request. Reject stale, duplicate and cross-project responses. Deny outstanding requests on disconnect. Never replay edits or approvals automatically after a crash.
- Expose narrow Tauri operations. Keep provider credentials out of the webview. Render model output as untrusted content. Validate paths and external links in the host. Do not expose arbitrary shell execution to the renderer.
- Preserve Plan, Manual, Edits, Auto and one-task Full Access semantics. Enforce them in the shared engine. Fail closed if a required native guard is unavailable. Preserve Custom Gateway consent and queued-task restrictions.
- On close with active work, offer to keep the window open or cancel and close. Terminate provider process trees and report possible partial changes on reopening.

### State and compatibility

Use the existing local Tria store and [preferences](../src/core/preferences.mjs). A fresh launch restores preferences and starts an empty chat. Prior chats open only through Resume. Keep the CLI and Desktop aligned on project identity, including symlinked paths and Windows drive casing. Preserve existing project keys during migration.

Before simultaneous CLI/Desktop edits, add shared session locking or conflict-aware writes in both clients. Until then, block a second writer with a clear explanation. Preserve concurrent preference changes and never silently overwrite a newer chat. Back up data before schema migrations and test downgrade behavior.

Current undo snapshots are memory-only. Label their lifetime in the alpha. Add persistent recovery with retention limits, preview and conflict checks before advertising restore across restarts.

## Milestones and acceptance checks

| Milestone | Deliverable | Exit check |
|---|---|---|
| 0. Packaging prototype | Tauri window, bundled runtime, worker handshake, project picker and CLI discovery on all three OSes. | Launch from Finder without shell setup. Windows and Linux CI launch a worker in a path containing spaces, stream a fixture reply and shut it down cleanly. |
| 1. Shared engine | Extract one normal chat turn, including approvals, events, state and cancellation. Run it through both frontends. | Identical fixture inputs produce matching tool activity, permission decisions and file outcomes. Existing CLI tests stay green. |
| 2. macOS private alpha | Project sidebar, conversation, composer, model and mode selection, activity, diffs, approvals, stop, retry, usage and diagnostics. | Complete the first-release scenario with a live provider. Test provider switching with a second signed-in CLI. Verify denial, cancellation and restart. |
| 3. Workflow and recovery | Run saved workflows, show each step, support plan approval, conditional checks, task queue, specialists, checkpoints and recovery. | A failed check or skipped required approval cannot launch an editing step. Restore a captured change without overwriting later unrelated edits. |
| 4. macOS public beta | Signed and notarized app and DMG, release notes, crash handling and compatibility matrix. | Install on a clean Mac, launch from Finder, upgrade while retaining state, verify permissions and confirm no orphan workers. |
| 5. Windows and Linux previews | Finish native installer and environment integration using the shared frontend and engine. | Pass the same live task, guard, cancellation, auth and upgrade checks independently on each OS before publishing its preview. |

Build the visual workflow editor, parallel task dashboard, optional voice controls, MCP management and application previews after the core desktop flow is reliable. Keep existing CLI features available during that work. Do not embed an app preview in a privileged webview.

## Platform implementation

| Area | macOS first | Windows | Linux |
|---|---|---|---|
| Initial target | Apple silicon. Add Intel after separate validation. | x64 native | x64 Ubuntu baseline |
| Desktop runtime | WKWebView | WebView2 | WebKitGTK |
| Package | Signed, notarized app and DMG | NSIS installer | Debian package first, AppImage after compatibility testing |
| CLI discovery | Test Finder launch, Homebrew, user-local and version-managed installations. | Test user PATH, native executables, npm shims and paths with spaces. | Test desktop launcher PATH, user-local binaries and version managers. |
| Permissions | Exercise existing sandbox-exec integration from the packaged app. | Bundle and test the AppContainer helper and restricted workspace copy. | Bundle and test the Landlock helper and unsupported-kernel behavior. |
| Cancellation | Stop the worker and provider process groups. | Verify descendant cleanup with Windows process management. | Stop process groups and verify no orphan children. |

Keep Codex’s native sandbox checks across platforms. Package helpers and runtime binaries by target architecture. Resolve bundled resources from the installed app, never the selected repository. Keep microphone and font setup optional. Make missing provider binaries actionable with a path picker and a diagnostic check.

## Test and release strategy

1. **Every pull request:** Run CLI regression tests, protocol and event-order tests, UI tests with fake providers, and native build and worker smoke checks on macOS, Windows and Ubuntu.
2. **Before each platform release:** Use disposable repositories and signed-in providers. Test new and existing projects, dirty working trees, paths with spaces and Unicode, missing tools, expired login, rate limits, denied approvals, provider failures and abrupt shutdown.
3. **Before distribution:** Verify packaged runtime licensing, platform signing, clean-machine installation, upgrade and rollback. Run live checks outside ordinary pull-request CI so credentials and paid usage stay controlled.
4. **Beta feedback:** Observe whether a tester can start a project, switch providers, identify the changed files and recover from a mistake without assistance. Collect diagnostics only with consent.

## First implementation ticket

Build the smallest end-to-end desktop prototype. Select a folder, start the worker, display the detected CLIs, stream a simulated edit proposal, accept or deny it, display the resulting diff and close cleanly. Use a disposable fixture repository. Run it from a packaged macOS app and the Windows/Linux CI runners. Resolve packaging, process cleanup and permission failures before expanding the UI.

## Technical references

- [Tauri sidecar packaging and target-specific binaries](https://v2.tauri.app/develop/sidecar/)
- [Tauri platform prerequisites](https://v2.tauri.app/start/prerequisites/)
- [macOS signing and notarization](https://v2.tauri.app/distribute/sign/macos/)
- [Existing Tria platform tests](testing.md) and [product priorities](product-assessment.md)
