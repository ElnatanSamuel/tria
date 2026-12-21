# Tria product assessment and roadmap

*Assessment of Tria 0.8.0-beta.2*

**Recommendation — recruit public beta testers now.** Start with developers and experienced AI-assisted builders who already use multiple coding subscriptions. Prioritize reliability, recovery and verification before promoting Tria to first-time builders.

Tria’s clearest use case is finishing a task across several coding tools. A developer can start in Claude Code, switch to Codex when a limit interrupts the work, and ask Antigravity to review the result. The next opportunity is helping that developer answer three questions.

- What changed?
- What evidence shows it works?
- How do I get back to the last working version?

This assessment draws on the implementation, [release notes](../RELEASE.md), [usage guide](usage.md), [testing notes](testing.md) and community discussions linked below. The discussions show recurring frustrations. They do not establish market size, adoption or willingness to pay. Scores and roadmap priorities are editorial judgments.

## 1. What developers are asking for

| Frustration | Current fit | What Tria offers or still needs |
|---|---|---|
| Hitting a provider limit mid-task | Strong | Switch providers and carry recent context forward. |
| Losing decisions when switching tools | Partial | Shared context helps, but long conversations can lose details. |
| Repeating project requirements | Partial | Project rules, notes and reusable roles reduce repetition. |
| Fixing one feature and breaking another | Partial | QA profiles and workflows exist. Reliable regression checks need stronger evidence. |
| Approving unfamiliar commands | Partial | Approval controls exist. Explain likely effects in plain language. |
| Losing working code | Partial | Checkpoints and selective undo exist. Undo snapshots disappear on restart. |
| Managing simultaneous tasks | Strong | Separate worktrees, dependency scheduling and patch review. |
| Understanding consumption and limits | Strong where supported | Local usage reports plus live Codex and Antigravity quotas. |
| Deciding whether an app is ready to ship | Gap | A repeatable release check should identify failures and unverified areas. |
| Getting started without CLI experience | Gap | Setup, permissions and tool terminology require guidance. |

### Handoffs across providers

A [Codex user on Reddit](https://www.reddit.com/r/codex/comments/1ujd16l/how_do_you_keep_flow_when_codex_hits_limits_and/) described the problem with asking an agent to summarize before switching. Once the limit hits, it may be too late to ask. A [Claude Code discussion](https://www.reddit.com/r/ClaudeCode/comments/1xfnlrb/claude_to_codex_and_back_again_while_working/) explored switching between Claude and Codex in one terminal.

**Product implication:** Maintain a running task record that survives an unexpected stop. Let the user inspect what the next provider will receive.

### Regressions and trust

Builders describe [a cycle of fixes that break other features](https://www.reddit.com/r/vibecoding/comments/1tnlnig/never_ending_cycle_of_vibe_coding_fix_something/) and [difficulty establishing a QA process for an AI-built app](https://www.reddit.com/r/SaaS/comments/1uo1tlv/does_anyone_have_a_good_qa_protocol_for_vibecoded/). Another [discussion about terminal approvals](https://www.reddit.com/r/vibecoding/comments/1ty547w/i_build_with_ai_tools_like_cursor_and_claude_code/) illustrates how little confidence a confirmation prompt provides when the user cannot interpret the command.

A [Cursor forum discussion about discarded checkpoints](https://forum.cursor.com/t/about-discard-all-changes-up-to-this-checkpoint/152875) also illustrates the importance of knowing what a restore operation affects and whether it can be reversed.

**Product implication:** Explain changes before approval, show actual test results afterward and preserve a path back to working code.

### Parallel work

An [Ask HN discussion about parallel coding sessions](https://news.ycombinator.com/item?id=47573483) highlights dependencies, wasted effort and review overhead. Parallel work is most useful when tasks are sufficiently independent.

**Product implication:** Keep Parallel available as an advanced feature. Show dependencies and likely conflicts before launch. Continue reviewing patches individually. Make clear that inferred file scopes are estimates.

## 2. Competitive position

| Product | Main attraction |
|---|---|
| [Conductor](https://www.conductor.build/docs) | Parallel coding agents and isolated workspaces |
| [OpenCode](https://opencode.ai/) | Open-source coding harness with broad model support |
| [Agent Deck](https://github.com/asheshgoplani/agent-deck) | Managing multiple AI coding sessions in one terminal |
| [agentctl](https://github.com/leofmarciano/agentctl) | Moving a coding session between native Claude Code and Codex |
| [CatchUp](https://github.com/wilbeibi/catchup) | Sharing context between coding agents |
| [Tria](../README.md) | Switching native CLIs, sharing context, running conditional workflows and reviewing changes in one terminal |

Several alternatives already handle switching or parallel sessions. Tria’s strongest pitch combines those capabilities with reusable specialists, per-stage model and effort choices, permission controls, and visibility into usage. A compelling demo should show one task moving through those steps.

## 3. Product scorecard

These ratings describe the reviewed beta. They are subjective estimates, not user survey results.

| Category | Score out of 10 |
|---|---:|
| Feature completeness | 9 |
| Usefulness for experienced developers | 8.5 |
| Usefulness for experienced vibe coders | 8 |
| Beginner friendliness | 5 |
| Originality | 7 |
| Terminal experience | 7 |
| Reliability | 6.5 |
| Release readiness | 7 |
| Growth potential | 8.5 |

The main beta risk is friction before users experience a successful handoff. Authentication failures, confusing permission prompts, lost preferences and unreliable terminal navigation can each end a first session. Test those paths on every supported platform.

## 4. Features to keep

| Capability | Why it matters |
|---|---|
| Native CLI switching and shared context | Continue work across subscriptions without repeating the entire task. |
| Custom and conditional workflows | Make a successful process repeatable. |
| Specialist agents | Save reusable roles, permissions and model choices. |
| Manual, Plan, Edits and Auto modes | Give people control over how work proceeds. |
| Live activity, diffs and file links | Show what happened and where. |
| Usage dashboard and budgets | Help users manage provider limits and session consumption. |
| `/doctor` | Diagnose setup and compatibility issues. |
| `/changes`, `/undo` and checkpoints | Help people inspect and recover work. |
| MCP and skills | Support existing developer tooling. |
| Parallel tasks | Let experienced users divide independent work. |
| Image attachments | Communicate visual bugs and intended designs. |
| Voice transcription and Amharic support | Improve accessibility and serve users overlooked by English-first tools. |

## 5. Interface decisions

Keep audio and dictation. RTK is already optional, and MCP and native session management are accessible from Tools. Keep workflow import and export in workflow management. Custom Gateway and prompt improvement remain experimental.

Keep the existing one-task confirmation for Full Access. Manual reviews proposed edits. Plan blocks direct edits. Command prompts depend on the provider and the scope of prior approvals.

Offer Ethiopic font installation through `/fonts` with an explanation of the account-wide VS Code changes. Use **CLI** for Codex, Claude Code and similar tools, **model** for the selected model, and **specialist** for reusable roles. Keep existing shortcuts and one interface for everyone.

## 6. What to build next

The commands and screens in this section are proposals. See the [usage guide](usage.md) for available commands.

### 1. Persistent recovery and restore points

Current selective undo retains captured text changes from up to eight changed turns in memory. Restarting discards those snapshots. Existing Git checkpoints cover tracked files.

Add automatic restore points before editing tasks, preserve them across restarts and let users name working versions. Show a preview, support restoring individual files and warn when a restore would overwrite unrelated later edits. Make retention and storage limits configurable.

```text
/restore

Today
› 14:32  Before authentication changes
  14:18  Working dashboard
  13:54  Before database migration
  13:21  Initial project

Enter preview    R restore    Esc cancel
```

Show exactly what each snapshot covers. Filesystem recovery cannot roll back external database operations or deployments.

### 2. Evidence-based verification

Offer `/verify` after implementation. Detect project checks, ask for required permissions and capture command output and exit status. Distinguish passed, failed, skipped, blocked and unconfigured checks.

```text
Project verification

✓ Build                    Passed
✓ Type checking            Passed
✓ Existing tests           122 passed
✗ Login regression         Failed
○ Browser testing          Not configured

› Fix and verify again
  Review findings
  Restore previous version
  Continue anyway
```

The current [workflow conditions](../src/core/conditions.mjs) can use model-reported verdicts such as `TRIA_PASS` and `TRIA_FAIL`. For objective checks, branch on execution results. Reserve model judgments for qualitative review. A missing or blocked check must stay unverified.

### 3. Release readiness

Build `/ship` on top of verification. Combine deterministic checks, configured testing tools and independent review. Keep this a readiness report unless the user explicitly requests deployment.

```text
Release readiness

✓ Production build
✓ Authentication checks
✓ Environment configuration
✗ Exposed credentials detected
✗ Missing access-control tests
⚠ No database backup configured
○ Payment flow not verified

2 blockers · 1 warning · 1 unverified

› Review blockers
  Fix issues with an agent
  Export report
```

Link each finding to evidence and identify checks that could not run. A successful scan cannot guarantee application security.

### 4. Plain-English permission explanations

Show likely effects alongside the exact command. Use local explanations for common operations to avoid spending model tokens. Mark unfamiliar commands as unclassified and keep the complete command accessible.

```text
Install Stripe’s JavaScript library

This may download packages, change package.json
and the lockfile, and run installation scripts.

Command
  npm install stripe

› Allow once
  Allow for session
  Deny
```

Explain the scope of a session approval before the user grants it.

### 5. Stronger context handoff

The [prompt builder](../src/core/prompts.mjs) includes up to four recent relevant turns, with a 5,000-character limit on that history excerpt, alongside other recorded context. Long-running tasks can lose important decisions.

Keep a structured record as work proceeds. Show the objective, completed work, open checks, constraints, changed files and transfer size. Let the user edit the transfer or continue without sharing context.

```text
Claude Code → Codex

Goal       Implement subscription payments
Completed  Checkout endpoint and payment UI
Remaining  Verify webhook signatures, add integration tests
Decisions  Keep existing authentication and pricing page
Changes    6 files · 184 additions · 32 deletions

› Continue with Codex
  Edit context
  Start without context
```

### 6. Setup and diagnostics

Use `/doctor` to show installed CLIs, sign-in status and any missing prerequisites. Keep one command interface. Show a suggested fix beside each failed check.

### 7. Visual application previews

A proposed `/preview` command could start a local development server, show its address, open a browser, capture screenshots, display server errors and stop the server. Later, support approved browser testing of local user journeys such as registration, login and checkout using test accounts and payment fixtures.

## 7. Flagship workflow

**Build → Verify → Fix → Review**

A proposed `/build Add Google authentication` preset could run the following sequence.

| Stage | Example assignment | Expected result |
|---|---|---|
| Plan | Architect using Claude Code | Explain the approach and wait for approval. |
| Implement | Developer using Codex | Apply the approved changes. |
| Verify | QA using Antigravity | Run permitted checks and capture evidence. |
| Repair | Developer | Fix failures and retry within a configured limit. |
| Review | Independent reviewer | Inspect the diff and identify unresolved risks. |
| Report | Tria | Summarize changes, test results and recovery options. |

Allow one provider to handle all stages. Let advanced users change the harness, model and effort for each step. Build the following proposed presets on the existing workflow builder where possible.

| Preset | Purpose |
|---|---|
| `/build` | Implement and verify a feature. |
| `/fix` | Reproduce, fix and retest a bug. |
| `/audit` | Inspect a project for problems. |
| `/audit-fix` | Audit, repair and verify. |
| `/ship` | Check release readiness. |
| `/explain` | Explain an unfamiliar codebase. |
| `/refactor` | Improve code while checking existing behavior. |

## 8. Who is most likely to adopt Tria?

| Audience | Estimated fit out of 10 |
|---|---:|
| Developers already using Claude Code and Codex | 9 |
| Indie hackers managing multiple subscriptions | 9 |
| Experienced vibe coders using Cursor and CLIs | 9 |
| Developers building side projects | 8.5 |
| Freelancers managing several client projects | 8 |
| Beginners coming from Lovable or Bolt | 5 |
| First-time builders without technical experience | 4 |

Start with people who already encounter rate limits, context loss and expensive retries. They can judge whether Tria makes their existing workflow easier. Recruit beginners separately to observe where setup, terminology and permissions cause confusion.

## 9. Launch positioning

### Your AI coding tools. One terminal.

**Start with Claude. Continue with Codex. Review with Antigravity. Keep your context.**

Use your existing subscriptions, build reusable workflows and stay in control of changes.

### Proposed 45-second launch demo

| Time | Demonstration |
|---|---|
| 0–5 seconds | Ask Claude to implement a feature. |
| 5–10 seconds | Show a provider limit interrupting the task. |
| 10–15 seconds | Switch to Codex with shared context. |
| 15–23 seconds | Continue implementing without repeating the request. |
| 23–30 seconds | Ask Antigravity to review the result. |
| 30–37 seconds | Show QA catching a regression. |
| 37–42 seconds | Fix and rerun the failing check. |
| 42–45 seconds | Show usage and recovery controls. |

For the current beta, demonstrate only working features. Save the full verification and persistent recovery sequence for a build that supports it.

## 10. Recommended roadmap

These milestones are proposals, not release commitments.

| Milestone | Focus |
|---|---|
| 0.8 beta | Stabilize authentication, preferences, permissions and terminal interaction. Recruit testers. |
| 0.9 | Persistent restore points, evidence-based verification and permission explanations. |
| 0.10 | Setup diagnostics, workflow presets and improved context handoff. |
| 1.0 | Release checks, browser verification and comprehensive cross-platform testing. |
| Later | Evaluate a graphical interface, shared workflow marketplace and additional harnesses. |

### What to validate during beta

1. Can someone install Tria, sign in and complete a first task without help?
2. Can they switch providers after an interruption without repeating the task or losing a key decision?
3. Can they tell which checks ran, which failed and which remain unverified?
4. Can they restore a previous version without losing unrelated work?
5. Do they choose Tria again for their next real project task?

The strongest evidence of product fit will be repeat use after a successful handoff, a caught regression or a recovered mistake.
