import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFile, spawnSync } from "node:child_process";
import { promisify } from "node:util";
import { run } from "../agents/engines.mjs";

const exec = promisify(execFile);

export async function gitIn(cwd, ...args) {
  return (await exec("git", args, { cwd, timeout: 20000 })).stdout.trim();
}

export async function runParallel({
  task,
  agents,
  models = {},
  signal,
  ask,
  onStatus,
  execute = run,
  cwd = process.cwd(),
}) {
  if (!task?.trim()) throw Error("Use /parallel <task>");
  if (!agents?.length) throw Error("Pick at least one installed agent.");
  await gitIn(cwd, "rev-parse", "--verify", "HEAD");

  const root = fs.mkdtempSync(path.join(os.tmpdir(), "tria-parallel-"));
  const worktrees = [];
  try {
    for (const a of agents) {
      const dir = path.join(root, a.replace(/[^\w-]/g, "_"));
      await gitIn(cwd, "worktree", "add", "--detach", dir, "HEAD");
      worktrees.push({ a, dir });
    }
    const status = Object.fromEntries(agents.map((a) => [a, "Working"]));
    onStatus?.({ ...status });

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
            "code",
            { mode: "edits", cwd: dir, ask: agentAsk },
          );
          const diff = await gitIn(dir, "diff", "HEAD");
          const files = await gitIn(dir, "diff", "--name-only", "HEAD");
          status[a] = "Done" + (files ? " (" + files.split("\n").length + " files)" : "");
          onStatus?.({ ...status });
          return { a, res, diff, files: files ? files.split("\n") : [] };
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
        if (!patch?.trim()) return;
        const r = spawnSync("git", ["apply", "--whitespace=nowarn"], {
          cwd,
          input: patch + "\n",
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
