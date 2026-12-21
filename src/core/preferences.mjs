import fs from "node:fs";
import path from "node:path";
import { createHash, randomUUID } from "node:crypto";

const hash = (text) => createHash("sha256").update(text).digest("hex");

function readRaw(file) {
  try {
    const raw = fs.readFileSync(file, "utf8");
    return { data: JSON.parse(raw), hash: hash(raw) };
  } catch (error) {
    if (error.code === "ENOENT") return { data: {}, hash: null };
    throw error;
  }
}

function read(file) {
  return readRaw(file).data;
}

function write(file, data) {
  const temp = file + "." + randomUUID();
  fs.writeFileSync(temp, JSON.stringify(data), { flag: "wx", mode: 0o600 });
  try {
    fs.renameSync(temp, file);
  } finally {
    fs.rmSync(temp, { force: true });
  }
}

// Preferences can change while another terminal owns a newer chat snapshot.
// Merge only explicitly selected fields, never write back that stale chat.
export function preferences(home, project, db) {
  const dir = path.join(home, "preferences");
  const file = path.join(dir, path.basename(project));
  const defaults = path.join(dir, "defaults.json");
  const local = read(file);
  const initial = !fs.existsSync(project) && !fs.existsSync(file) ? read(defaults) : {};
  const saved = { ...initial, ...local };
  for (const key of ["lastAgent", "permissionMode", "audioRouting"])
    if (saved[key] !== undefined) db[key] = saved[key];
  for (const key of ["choices", "efforts", "recent"])
    if (saved[key]) db[key] = { ...db[key], ...saved[key] };

  return (agent, { mode, model, routing } = {}) => {
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    const apply = (next, shared) => {
      next.lastAgent = agent;
      if (agent !== "free") shared.lastAgent = agent;
      // Permission modes never travel to a different workspace.
      if (mode && mode !== "full") next.permissionMode = mode;
      if (routing) next.audioRouting = db.audioRouting;
      if (model !== undefined) {
        const key = JSON.stringify([agent, model]);
        for (const target of agent === "free" ? [next] : [next, shared]) {
          (target.choices ??= {})[agent] = model;
          (target.efforts ??= {})[key] = db.efforts?.[key] || "";
        }
        (next.recent ??= {})[agent] = db.recent[agent] || [];
      }
      return { next, shared };
    };
    const localSnap = readRaw(file);
    const next = fs.existsSync(file) ? localSnap.data : structuredClone(initial);
    const sharedSnap = readRaw(defaults);
    const shared = sharedSnap.data;
    apply(next, shared);
    // Re-read once if another window changed defaults.json or local prefs concurrently.
    const latestShared = readRaw(defaults);
    const finalShared =
      latestShared.hash !== sharedSnap.hash
        ? apply(structuredClone(next), latestShared.data).shared
        : shared;
    const latestLocal = readRaw(file);
    const finalLocal =
      latestLocal.hash !== localSnap.hash
        ? apply(latestLocal.data, structuredClone(finalShared)).next
        : next;
    write(file, finalLocal);
    if (JSON.stringify(finalShared) !== JSON.stringify(latestShared.data))
      write(defaults, finalShared);
  };
}
