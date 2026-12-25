import fs from "node:fs";
import path from "node:path";
import { writeAtomic } from "./write-atomic.mjs";
import { withFileLock } from "./desktop-history.mjs";

function read(file) {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch (error) {
    if (error.code === "ENOENT") return {};
    if (error instanceof SyntaxError)
      throw Error("Corrupt preferences (" + file + "): " + error.message);
    throw error;
  }
}

const write = (file, data) => writeAtomic(file, JSON.stringify(data), 0o600);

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
    withFileLock(path.join(dir, ".prefs.lock"), () => {
      const next = fs.existsSync(file) ? read(file) : structuredClone(initial);
      const shared = read(defaults);
      const beforeShared = JSON.stringify(shared);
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
      write(file, next);
      if (JSON.stringify(shared) !== beforeShared) write(defaults, shared);
    });
  };
}
