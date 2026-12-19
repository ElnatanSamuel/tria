import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { randomUUID } from "node:crypto";
const exec = promisify(execFile);
// git stash create records the index and working tree without resetting either.
export async function checkpoint(cwd = process.cwd()) {
  const git = async (...args) =>
    (await exec("git", args, { cwd, timeout: 20000 })).stdout.trim();
  const head = await git("rev-parse", "--verify", "HEAD");
  const commit = (await git("stash", "create", "Tria checkpoint")) || head;
  const ref = "refs/tria/" + Date.now() + "-" + randomUUID().slice(0, 6);
  await git("update-ref", ref, commit, "");
  return ref;
}
