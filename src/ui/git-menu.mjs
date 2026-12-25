import path from "node:path";
import {
  ciStatus,
  detectDeployTargets,
  gitBranches,
  gitCreatePr,
  gitMergeBranch,
  gitPrePrFiles,
  gitPrReadiness,
  gitPruneWorktrees,
  gitSafeCommit,
  gitStatusTree,
  gitSwitchBranch,
  gitSyncMain,
  gitWorktreeAdd,
  gitWorktreeRemove,
  gitWorktrees,
  writeDeployWorkflow,
} from "../core/git-ops.mjs";

export function formatGitSummary(info, ci) {
  const wt = info.worktrees.length
    ? info.worktrees
        .map((w) => `  - ${w.branch || "?"} · ${w.head || ""} · ${path.basename(w.path) || w.path}`)
        .join("\n")
    : "  (none)";
  const ciLines = ci.files.length
    ? ci.files.map((f) => `  - .github/workflows/${f}`).join("\n")
    : "  (no .github/workflows/*.yml)";
  const runLines = ci.runs.length
    ? ci.runs
        .map((r) => `  - ${r.conclusion || r.status} · ${r.headBranch}: ${r.displayTitle}`)
        .join("\n")
    : ci.ghError
      ? `  (gh: ${ci.ghError})`
      : "  (no recent runs)";
  return [
    `Branch: ${info.header}`,
    `Changes: ${info.staged} staged · ${info.unstaged} modified · ${info.untracked} untracked`,
    "",
    "Worktrees:",
    wt,
    "",
    "Recent commits:",
    ...(info.commits.length ? info.commits.map((c) => "  " + c) : ["  (none)"]),
    "",
    "CI/CD workflows:",
    ciLines,
    "Recent CI runs:",
    runLines,
  ].join("\n");
}

export async function gitMenu({ arg = "", ask, add, access, submit, localOnly = false, cwd = process.cwd() }) {
  const cleanArg = String(arg || "").trim();
  if (cleanArg === "status" || cleanArg === "tree") {
    const [info, ci] = await Promise.all([gitStatusTree(cwd), ciStatus(cwd, { localOnly })]);
    return add("Git · " + info.branch, formatGitSummary(info, ci));
  }
  if (cleanArg === "ci") {
    const ci = await ciStatus(cwd, { localOnly });
    return add(
      "CI/CD",
      [
        "Workflows: " + (ci.files.join(", ") || "none"),
        ...(ci.runs.length
          ? ci.runs.map((r) => `${r.conclusion || r.status} · ${r.headBranch}: ${r.displayTitle}`)
          : [ci.ghError || "No recent runs found."]),
      ].join("\n"),
    );
  }
  if (cleanArg.startsWith("commit ")) {
    const commitLine = await gitSafeCommit(cwd, cleanArg.slice(7), {
      stageAll: true,
      access,
    });
    return add("Committed", commitLine);
  }
  if (cleanArg === "ship") {
    if (access === "plan") throw Error("Leave Plan mode before running /git ship.");
    const [{ base, files }, readiness] = await Promise.all([
      gitPrePrFiles(cwd),
      gitPrReadiness(cwd),
    ]);
    if (!readiness.secretsClean) {
      throw Error(
        "Ship blocked — secret detected in staged changes: " +
          readiness.secrets.map((s) => `${s.file} (${s.kind})`).join(", "),
      );
    }
    const scope = files.length
      ? `these touched files (vs ${base}): ${files.slice(0, 30).join(", ")}`
      : "the current branch";
    const prompt = `/ship Audit and fix ${scope}, run /verify checks, then prepare a clean commit & PR.`;
    if (submit) return submit(prompt);
    return add("Ship PR", prompt);
  }

  for (;;) {
    const [info, ci] = await Promise.all([gitStatusTree(cwd), ciStatus(cwd, { localOnly })]);
    const actions = [
      "View status, worktrees & CI summary",
      "Switch branch",
      "Create new branch",
      "Add Git worktree",
      "Remove Tria worktree",
      "Sync with main (0-token rebase)",
      "Prune merged worktrees & branches",
      "Merge branch (with optional squash)",
      "Safe commit (scan secrets first)",
      "Create Pull Request (gh)",
      "Ship PR (Audit touched → Verify → Commit → PR)",
      "Generate CI/CD or Deploy workflow + secrets checklist",
      "Close",
    ];
    const choice = await ask({
      title: `Git · ${info.branch} (${info.staged} staged · ${info.unstaged} mod · ${info.worktrees.length} worktrees)`,
      details: formatGitSummary(info, ci),
      items: actions,
    });
    if (choice === null || choice === actions.length - 1) return;
    if (choice === 0) return add("Git · " + info.branch, formatGitSummary(info, ci));
    if (choice === 1) {
      const branches = await gitBranches(cwd);
      if (!branches.length) { add("Git", "No branches found."); continue; }
      const picked = await ask({ title: "Switch to branch", items: [...branches, "Back"] });
      if (picked === null || picked === branches.length) continue;
      await gitSwitchBranch(cwd, branches[picked], false);
      return add("Switched branch", branches[picked]);
    }
    if (choice === 2) {
      const name = await ask({ title: "New branch name", free: true });
      if (!name) continue;
      await gitSwitchBranch(cwd, name, true);
      return add("Created branch", name);
    }
    if (choice === 3) {
      if (access === "plan") throw Error("Leave Plan mode before creating a worktree.");
      const name = await ask({ title: "Branch name for new worktree", free: true });
      if (!name) continue;
      const res = await gitWorktreeAdd(cwd, name);
      return add("Worktree added", `${res.branch} → ${res.dir}`);
    }
    if (choice === 4) {
      const list = (await gitWorktrees(cwd)).filter((w) => w.path.includes(".tria"));
      if (!list.length) { add("Worktrees", "No Tria-managed worktrees under .tria/worktrees."); continue; }
      const picked = await ask({
        title: "Remove worktree",
        items: [...list.map((w) => `${w.branch || "?"} · ${w.path}`), "Back"],
      });
      if (picked === null || picked === list.length) continue;
      return add("Worktree removed", await gitWorktreeRemove(cwd, list[picked].path));
    }
    if (choice === 5) {
      if (access === "plan") throw Error("Leave Plan mode before rebasing.");
      const res = await gitSyncMain(cwd);
      return add(
        "Sync main",
        res.ok
          ? res.upToDate ? `Already on ${res.base}.` : `Synced with ${res.base} (0 tokens).`
          : `Rebase conflicts with ${res.base}: ${res.conflicts.join(", ")}`,
      );
    }
    if (choice === 6) {
      if (access === "plan") throw Error("Leave Plan mode before pruning.");
      const res = await gitPruneWorktrees(cwd);
      return add("Pruned", `Removed ${res.removedTrees.length} worktree(s), ${res.deletedBranches.length} merged branch(es).`);
    }
    if (choice === 7) {
      if (access === "plan") throw Error("Leave Plan mode before merging.");
      const branches = (await gitBranches(cwd)).filter((b) => b !== info.branch);
      if (!branches.length) { add("Merge", "No other branches to merge."); continue; }
      const picked = await ask({ title: `Merge into ${info.branch}`, items: [...branches, "Back"] });
      if (picked === null || picked === branches.length) continue;
      const mode = await ask({ title: "Merge strategy", items: ["Squash merge (1 clean commit)", "Standard merge (--no-ff)", "Cancel"] });
      if (mode === null || mode === 2) continue;
      const res = await gitMergeBranch(cwd, branches[picked], { squash: mode === 0, access });
      return add("Merge", res.ok ? `Merged ${branches[picked]} cleanly (0 tokens).` : `Conflicts: ${res.conflicts.join(", ")}`);
    }
    if (choice === 8) {
      const msg = await ask({ title: "Commit message (stages non-ignored changes & scans secrets)", free: true });
      if (!msg) continue;
      return add("Committed", await gitSafeCommit(cwd, msg, { stageAll: true, access }));
    }
    if (choice === 9) {
      if (access === "plan") throw Error("Leave Plan mode before creating a PR.");
      const title = await ask({ title: "PR title", free: true });
      if (!title) continue;
      const pushPick = await ask({ title: `Push ${info.branch} and open PR?`, items: ["Cancel", "Push & Create PR", "Create PR without push"] });
      if (pushPick !== 1 && pushPick !== 2) continue;
      const pr = await gitCreatePr(cwd, { title, body: info.commits.slice(0, 5).join("\n"), push: pushPick === 1, access });
      return add("PR created", pr.url || pr.branch);
    }
    if (choice === 10) {
      if (access === "plan") throw Error("Leave Plan mode before running /git ship.");
      const { base, files } = await gitPrePrFiles(cwd);
      const scope = files.length
        ? `these touched files (vs ${base}): ${files.slice(0, 30).join(", ")}`
        : "the current branch";
      const prompt = `/ship Audit and fix ${scope}, run /verify checks, then prepare a clean commit & PR.`;
      if (submit) return submit(prompt);
      return add("Ship PR", prompt);
    }
    if (choice === 11) {
      if (access === "plan") throw Error("Leave Plan mode before writing workflows.");
      const presets = detectDeployTargets(cwd);
      const picked = await ask({
        title: "Choose CI/CD or Deploy workflow",
        items: [
          ...presets.map((p) => `${p.label}${p.detected && p.id !== "ci" && p.id !== "release" ? " · detected" : ""}`),
          "Back",
        ],
      });
      if (picked === null || picked === presets.length) continue;
      const spec = presets[picked];
      const exists = ci.files.includes(spec.file);
      if (exists && (await ask({ title: `.github/workflows/${spec.file} already exists. Overwrite?`, items: ["Cancel", `Overwrite ${spec.file}`] })) !== 1)
        continue;
      const res = writeDeployWorkflow(cwd, spec.id, { overwrite: exists, access });
      const checklist = res.secrets.length
        ? "\n\nRequired GitHub Repo Secrets:\n" + res.secrets.map((s) => `  - ${s}`).join("\n")
        : "\n\nNo extra API secrets needed (uses default GITHUB_TOKEN).";
      return add("Created " + res.path, res.content + checklist);
    }
  }
}
