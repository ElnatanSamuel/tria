import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFile, spawnSync } from "node:child_process";
import { promisify } from "node:util";
import { run } from "../agents/engines.mjs";
import { policy } from "./project.mjs";

const exec = promisify(execFile);

export async function gitIn(cwd, ...args) {
  return (await exec("git", args, { cwd, timeout: 20000 })).stdout.trim();
}

export async function runParallel({
  task,
  agents,
  models = {},
  access = "manual",
  signal,
  ask,
  onStatus,
  permissionGuard,
  execute = run,
  cwd = process.cwd(),
}) {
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
    for (const a of agents) {
      const dir = path.join(root, a.replace(/[^\w-]/g, "_"));
      await gitIn(cwd, "worktree", "add", "--detach", dir, base);
      worktrees.push({ a, dir });
    }
    const status = Object.fromEntries(agents.map((a) => [a, "Working"]));
    onStatus?.({ ...status });

    const taskRules = new Set();
    const settled = await Promise.allSettled(
      worktrees.map(async ({ a, dir }) => {
        try {
          const agentAsk = ask
            ? (spec) => ask({ ...spec, abortOnCancel: false })
            : ask;
          const res = await execute(
            a,
            models[a] || "",
            task + "\nWork only inside: " + dir,
            [],
            signal,
            () => {},
            access === "plan" ? "review" : "code",
            {
              mode: access,
              cwd: dir,
              ask: agentAsk,
              permissionScope: permissionGuard
                ? { guard: permissionGuard, taskRules }
                : undefined,
            },
          );
          // Include newly created files and preserve trailing spaces in patches.
          if (access !== "plan") await gitIn(dir, "add", "-N", "--", ".");
          const { stdout: names } = await exec(
            "git",
            ["diff", "--name-only", "-z", base],
            { cwd: dir, timeout: 20000 },
          );
          const allFiles = names.split("\0").filter(Boolean);
          const files = allFiles.filter((f) => !policy().blocked(f));
          const diffArgs = ["diff", "--no-ext-diff", "--binary", base];
          if (files.length !== allFiles.length)
            diffArgs.push("--", ...files);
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
          return { a, res, diff, files };
        } catch (err) {
          status[a] = "Failed";
          onStatus?.({ ...status });
          throw err;
        }
      }),
    );

    const ok = settled
      .filter((r) => r.status === "fulfilled")
      .map((r) => r.value);
    const failed = settled
      .map((r, i) =>
        r.status === "rejected"
          ? { a: agents[i], error: r.reason?.message || "Failed" }
          : null,
      )
      .filter(Boolean);

    return {
      ok,
      failed,
      apply: (patch) => {
        if (access === "plan") throw Error("Plan mode cannot apply a patch.");
        if (!patch?.trim()) return;
        if (/^(?:new file mode|old mode|new mode) 120000$/m.test(patch))
          throw Error("Refusing to apply a patch that adds or changes symlinks.");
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
