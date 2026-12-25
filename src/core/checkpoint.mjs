import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { randomUUID } from "node:crypto";
const exec = promisify(execFile);
const MAX_REFS = 100;
// git stash create records the index and working tree without resetting either.
export async function checkpoint(cwd = process.cwd()) {
  const git = async (...args) =>
    (await exec("git", args, { cwd, timeout: 20000 })).stdout.trim();
  const head = await git("rev-parse", "--verify", "HEAD");
  const commit = (await git("stash", "create", "Tria checkpoint")) || head;
  const ref = "refs/tria/" + Date.now() + "-" + randomUUID().slice(0, 6);
  await git("update-ref", ref, commit, "");
  try {
    const all = (
      await git("for-each-ref", "--sort=-refname", "--format=%(refname)", "refs/tria/")
    )
      .split("\n")
      .filter(Boolean);
    for (const stale of all.slice(MAX_REFS)) {
      await git("update-ref", "-d", stale).catch(() => {});
    }
  } catch {}
  return ref;
}
