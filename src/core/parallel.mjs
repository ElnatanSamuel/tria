import { promptSize } from "./usage.mjs";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFile, spawnSync } from "node:child_process";
import { promisify } from "node:util";
import { run } from "../agents/engines.mjs";
import { claudeRoute } from "../agents/profiles.mjs";
import { bootstrapWorktree, gitMergeBranch } from "./git-ops.mjs";
import { policy } from "./project.mjs";

const exec = promisify(execFile);

export async function gitIn(cwd, ...args) {
  return (await exec("git", args, { cwd, timeout: 20000 })).stdout.trim();
}

export function schedule(agents, team) {
  const ordered = [...agents].sort(
    (a, b) => (team?.[b]?.weight ?? 1) - (team?.[a]?.weight ?? 1),
  );
  const plan = [];
  for (const a of ordered) {
    const paths = team?.[a]?.paths || [];
    const dependencies = new Set();
    for (const previous of plan) {
      const other = team?.[previous.a];
      if (
        !other?.write ||
        !paths.some((x) =>
          other.paths?.some(
            (y) =>
              x === "." ||
              y === "." ||
              x === y ||
              x.startsWith(y + "/") ||
              y.startsWith(x + "/"),
          ),
        )
      )
        continue;
      for (const id of [...previous.wait, previous.a]) dependencies.add(id);
    }
    plan.push({ a, wait: ordered.filter((id) => dependencies.has(id)) });
  }
  return plan;
}

export async function runParallel({
  task,
  agents,
  team,
  leanAgy = false,
  models = {},
  access = "manual",
  signal,
  ask,
  authorize,
  onStatus,
  permissionGuard,
  execute = run,
  cwd = process.cwd(),
  branchPrefix = "",
}) {
  if (agents?.some(a => (team?.[a]?.a || a) === "api")) throw Error("Parallel worktrees require a native CLI.");
  if (!task?.trim()) throw Error("Use /parallel <task>");
  if (!agents?.length) throw Error("Pick at least one installed agent.");
  if (access === "manual")
    throw Error("Use /mode edits or /mode plan before running /parallel.");
  let base;
  try {
    base = await gitIn(cwd, "rev-parse", "--verify", "HEAD");
  } catch {
    throw Error(
      "Parallel needs a Git repository with at least one commit. Open a committed project and try /parallel again.",
    );
  }

  const root = fs.mkdtempSync(path.join(os.tmpdir(), "tria-parallel-"));
  const worktrees = [];
  try {
    const plan = schedule(agents, team);
    const createdBranches = [];
    for (const { a, wait } of plan) {
      const dir = path.join(root, a.replace(/[^\w-]/g, "_"));
      const branchName = branchPrefix
        ? `${branchPrefix}-${a.replace(/[^\w-]/g, "-").toLowerCase()}`
        : "";
      if (branchName) {
        await gitIn(cwd, "worktree", "add", "-b", branchName, dir, base);
        createdBranches.push(branchName);
      } else {
        await gitIn(cwd, "worktree", "add", "--detach", dir, base);
      }
      bootstrapWorktree(cwd, dir);
      worktrees.push({ a, dir, wait, branch: branchName });
    }
    const status = Object.fromEntries(
      plan.map(({ a, wait }) => [
        a,
        wait.length ? "Waiting for " + wait.join(", ") : "Working",
      ]),
    );
    onStatus?.({ ...status });

    const taskRules = new Set();
    const jobs = new Map();
    for (const { a, dir, wait } of worktrees) {
      jobs.set(
        a,
        (async () => {
          try {
            let baseline = base;
            for (const id of wait) {
              let prior;
              try {
                prior = await jobs.get(id);
              } catch {
                throw Error("Prerequisite " + id + " failed.");
              }
              signal?.throwIfAborted();
              if (!prior.diff) continue;
              if (
                /^(?:new file mode|old mode|new mode) 120000$/m.test(prior.diff)
              )
                throw Error("Cannot forward symlink changes to another task.");
              const applied = spawnSync(
                "git",
                ["apply", "--index", "--whitespace=nowarn"],
                { cwd: dir, input: prior.diff, encoding: "utf8" },
              );
              if (applied.status !== 0)
                throw Error(
                  "Could not combine prerequisite " +
                    id +
                    ". Review its patch first.",
                );
              baseline = await gitIn(dir, "write-tree");
            }
            signal?.throwIfAborted();
            status[a] = "Working";
            onStatus?.({ ...status });
            const agentAsk = ask
              ? (spec) => ask({ ...spec, abortOnCancel: false })
              : ask;
            const profile = team?.[a];
            const provider = profile?.a || a;
            if (["claude", "free"].includes(provider)) {
              const route = claudeRoute(cwd);
              if (route) {
                const ok = authorize
                  ? await authorize(provider, route)
                  : ask
                    ? (await ask({
                        title:
                          "Claude Code · " +
                          route +
                          "\nSend this project context through your configured route?",
                        items: ["Cancel", "Use route"],
                        abortOnCancel: false,
                      })) === 1
                    : false;
                if (!ok)
                  throw Error("Blocked unapproved Claude route: " + route);
              }
            }
            const mode = profile && !profile.write ? "plan" : access;
            const outbound =
              (profile?.instruction ? profile.instruction + "\n" : "") +
              (profile?.task || task) +
              "\nWork only inside: " +
              dir;
            const res = await execute(
              provider,
              profile?.model ?? models[a] ?? "",
              outbound,
              [],
              signal,
              () => {},
              mode === "plan" ? "review" : "code",
              {
                mode,
                leanAgy,
                effort: profile?.effort,
                cwd: dir,
                ask: agentAsk,
                permissionScope: permissionGuard
                  ? { guard: permissionGuard, taskRules }
                  : undefined,
              },
            );
            res.promptSize = promptSize(profile?.task || task, outbound);
            if ((profile?.a || a) === "agy") res.leanAgy = leanAgy;
            if (mode === "plan") {
              status[a] = "Done";
              onStatus?.({ ...status });
              return { a, res, diff: "", files: [] };
            }
            // Include newly created files and preserve trailing spaces in patches.
            if (access !== "plan") await gitIn(dir, "add", "-N", "--", ".");
            const { stdout: names } = await exec(
              "git",
              ["diff", "--name-only", "--no-renames", "-z", baseline],
              { cwd: dir, timeout: 20000 },
            );
            const allFiles = names.split("\0").filter(Boolean);
            const { blocked } = policy();
            const files = allFiles.filter((f) => !blocked(f));
            const diffArgs = [
              "diff",
              "--no-ext-diff",
              "--binary",
              "--no-renames",
              baseline,
            ];
            if (files.length !== allFiles.length)
              diffArgs.push("--", ...files.map((f) => ":(literal)" + f));
            const { stdout: diff } =
              files.length === 0 && allFiles.length > 0
                ? { stdout: "" }
                : await exec("git", diffArgs, {
                    cwd: dir,
                    timeout: 20000,
                    maxBuffer: 8 * 1024 * 1024,
                  });
            status[a] =
              "Done" + (files.length ? " (" + files.length + " files)" : "");
            onStatus?.({ ...status });
            return { a, res, diff, files, wait };
          } catch (err) {
            status[a] = "Failed";
            onStatus?.({ ...status });
            throw err;
          }
        })(),
      );
    }
    const settled = await Promise.allSettled(jobs.values());

    const ok = settled
      .filter((r) => r.status === "fulfilled")
      .map((r) => r.value);
    const failed = settled
      .map((r, i) =>
        r.status === "rejected"
          ? { a: plan[i].a, error: r.reason?.message || "Failed" }
          : null,
      )
      .filter(Boolean);

    return {
      ok,
      failed,
      branches: createdBranches,
      merge: async (branch, target = "") =>
        gitMergeBranch(cwd, branch, { target, access }),
      apply: (patch) => {
        if (access === "plan") throw Error("Plan mode cannot apply a patch.");
        if (!patch?.trim()) return;
        if (/^(?:new file mode|old mode|new mode) 120000$/m.test(patch))
          throw Error(
            "Refusing to apply a patch that adds or changes symlinks.",
          );
        const check = spawnSync(
          "git",
          ["apply", "--check", "--whitespace=nowarn"],
          {
            cwd,
            input: patch,
            encoding: "utf8",
          },
        );
        if (check.status !== 0)
          throw Error(check.stderr || "Patch conflicts with working tree.");
        const r = spawnSync("git", ["apply", "--whitespace=nowarn"], {
          cwd,
          input: patch,
          encoding: "utf8",
        });
        if (r.status !== 0) throw Error(r.stderr || "git apply failed.");
      },
    };
  } finally {
    for (const { dir } of worktrees) {
      await gitIn(cwd, "worktree", "remove", "--force", dir).catch(() => {});
    }
    fs.rmSync(root, { recursive: true, force: true });
  }
}
