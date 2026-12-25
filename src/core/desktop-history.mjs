import fs from "node:fs";
import path from "node:path";
import { createHash, randomUUID } from "node:crypto";
import { writeAtomic } from "./write-atomic.mjs";

const hash = (text) => createHash("sha256").update(text).digest("hex");
const equal = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const conflict = () => {
  throw Error(
    "Project state changed in another window. Restart Tria before saving.",
  );
};

function isAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return e.code === "EPERM";
  }
}

export function withFileLock(lock, fn, timeoutMs = 2500) {
  const meta = path.join(lock, "owner.json");
  const token = randomUUID();
  const reclaimStale = () => {
    const stale = lock + ".stale." + randomUUID();
    try {
      fs.renameSync(lock, stale);
      fs.rmSync(stale, { recursive: true, force: true });
    } catch {}
  };
  const deadline = Date.now() + timeoutMs;
  while (true) {
    try {
      fs.mkdirSync(lock);
      try {
        writeAtomic(
          meta,
          JSON.stringify({ pid: process.pid, at: Date.now(), token }),
          0o600,
        );
      } catch (err) {
        fs.rmSync(lock, { recursive: true, force: true });
        throw err;
      }
      break;
    } catch (e) {
      if (e.code !== "EEXIST" || Date.now() >= deadline) throw e;
      try {
        const info = JSON.parse(fs.readFileSync(meta, "utf8"));
        if (!isAlive(info?.pid)) {
          reclaimStale();
          continue;
        }
      } catch (readErr) {
        if (readErr.code === "ENOENT" || readErr instanceof SyntaxError) {
          try {
            if (Date.now() - fs.statSync(lock).mtimeMs > 5000) {
              reclaimStale();
              continue;
            }
          } catch {}
        }
      }
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 10);
    }
  }
  try {
    return fn();
  } finally {
    try {
      const info = JSON.parse(fs.readFileSync(meta, "utf8"));
      if (info?.token === token) fs.rmSync(lock, { recursive: true, force: true });
    } catch {}
  }
}

// Only sibling workers may rebase a save. Other windows and external edits
// retain the normal stale-writer protection.
export function desktopHistory(file, db, initialHash) {
  const stamp = file + ".desktop";
  const lock = stamp + ".lock";
  const mark = (digest) => process.ppid + ":" + digest;
  let last = initialHash;
  for (const [i, chat] of db.sessions.entries())
    chat.triaId ||= hash(i + ":" + JSON.stringify(chat));
  let base = JSON.parse(JSON.stringify(db));

  function save() {
    withFileLock(lock, () => {
      const fStat = fs.lstatSync(file, { throwIfNoEntry: false });
      const sStat = fs.lstatSync(stamp, { throwIfNoEntry: false });
      if ((fStat && fStat.isSymbolicLink()) || (sStat && sStat.isSymbolicLink()))
        throw Error("Refusing symlinked project state file.");
      const raw = fStat ? fs.readFileSync(file, "utf8") : null;
      const digest = raw === null ? null : hash(raw);
      if (
        last !== digest &&
        (!raw ||
          !fs.existsSync(stamp) ||
          fs.readFileSync(stamp, "utf8") !== mark(digest))
      )
        conflict();
      const disk = last === digest ? null : JSON.parse(raw);
      for (const chat of db.sessions) chat.triaId ||= randomUUID();
      const next = raw ? JSON.parse(raw) : {};
      // Preserve settings that this worker has not touched.
      for (const key of new Set([...Object.keys(base), ...Object.keys(db)])) {
        if (key === "sessions") continue;
        if (!raw || !equal(base[key], db[key])) {
          if (Object.hasOwn(db, key)) next[key] = db[key];
          else delete next[key];
        }
      }
      let rows = db.sessions;
      if (disk) {
        const before = new Map(base.sessions.map((c) => [c.triaId, c]));
        const local = new Map(rows.map((c) => [c.triaId, c]));
        const remote = new Map(disk.sessions.map((c) => [c.triaId, c]));
        for (const [id, old] of before) {
          const mine = local.get(id),
            theirs = remote.get(id);
          if (!equal(old, mine) && !equal(old, theirs) && !equal(mine, theirs))
            conflict();
          if (!mine) remote.delete(id);
          else if (equal(old, theirs)) remote.set(id, mine);
        }
        const changed = rows.filter((c) => !equal(c, before.get(c.triaId)));
        for (const c of changed) remote.delete(c.triaId);
        rows = [...changed, ...remote.values()];
      }
      next.sessions = rows.slice(0, 50);
      const text = JSON.stringify(next);
      writeAtomic(file, text, 0o600);
      last = hash(text);
      db.sessions = next.sessions;
      base = JSON.parse(JSON.stringify(db));
      writeAtomic(stamp, mark(last), 0o600);
    });
  }
  // A sibling can finish while this worker is streaming. Keep the live
  // session object (including unsaved inputs) and refresh only its neighbors.
  save.refresh = (current) => {
    if (!fs.existsSync(file) || !fs.existsSync(stamp)) return false;
    const raw = fs.readFileSync(file, "utf8");
    const digest = hash(raw);
    if (digest === last || fs.readFileSync(stamp, "utf8") !== mark(digest))
      return false;
    const rows = JSON.parse(raw).sessions;
    const previous = base.sessions.find((c) => c.triaId === current.triaId);
    if (
      !equal(
        previous,
        rows.find((c) => c.triaId === current.triaId),
      )
    )
      return false;
    if (
      !equal(
        db.sessions.filter((c) => c !== current),
        base.sessions.filter((c) => c.triaId !== current.triaId),
      )
    )
      return false;
    db.sessions = rows.map((c) => (c.triaId === current.triaId ? current : c));
    base.sessions = JSON.parse(JSON.stringify(rows));
    last = digest;
    return true;
  };
  return save;
}
