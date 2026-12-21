# Testing Tria on three operating systems from a Mac

Open [Tria Actions](https://github.com/ElnatanSamuel/tria/actions/workflows/test.yml). Select the run for your commit. Expand the Ubuntu, Windows and macOS jobs, then expand **Run npm test** to inspect individual results. **Re-run all jobs** checks the same commit again. Push a new commit to your test branch to test newer code. Local edits are invisible to GitHub.

With GitHub CLI signed in, run these commands from the repository on your Mac.

```sh
gh run list -R ElnatanSamuel/tria --workflow test.yml --branch test/platform-modes --limit 5
gh run watch RUN_ID -R ElnatanSamuel/tria --exit-status
gh run view RUN_ID -R ElnatanSamuel/tria --log-failed
```

Replace RUN_ID with the number shown in the list. To repeat an existing run use `gh run rerun RUN_ID -R ElnatanSamuel/tria` before watching. Use the branch name where your change was pushed.

## Coverage

Each runner builds with Node 22, runs tests with normal and simulated gateway settings, then checks the staged installer and launcher. Windows runs portable equivalents of the Unix fixtures. Missing required checks or skipped tests fail the run. Tests use temporary projects and simulated providers. No provider keys are needed. Tests include Manual edit decisions, Plan tool denials, permission persistence, one-shot Full Access, workflow handoffs, retries, Git worktrees and review-only output.

## Live check before release

Use a disposable Git project with a committed text file and no credentials. Run one installed, signed-in provider at a time. Live prompts may use quota. Repeat in an interactive terminal on each target OS.

1. Start with a clean `git status --short`. Run `tria`, choose the harness, then `/mode plan`. Ask to replace a line in the file. Verify the original text is unchanged and no new files appear.
2. In `/mode manual`, ask for a change. Deny it and check the file again. Repeat, approve once, and inspect `git diff`. Ask for another change and verify another approval is required.
3. Run a saved read then edit workflow. Verify the read step leaves the file unchanged. Stop at the edit checkpoint. Restart Tria to check that the saved mode returns and Full Access never persists.
4. Try `/parallel` with two tasks on a clean commit. Check that the first stays in draft. In Plan, check that no patch is offered. In an editing run, discard the patches and verify the original checkout is unchanged.

A vendor CLI can perform operations outside Tria’s approval callbacks. Run `/doctor` for a local write probe using sandbox-exec, Landlock or AppContainer. Codex checks its own sandbox per restricted thread. A command approved during a Manual or non-Plan review stage may modify files. Git status cannot detect all side effects. Check real sign-in, terminal selection, clipboard and microphone behavior separately.
