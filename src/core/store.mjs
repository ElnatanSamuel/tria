import { desktopHistory } from "./desktop-history.mjs";
import { preferences } from "./preferences.mjs";
import { workflowStore } from "./flow-store.mjs";
import { writeAtomic } from "./write-atomic.mjs";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { createHash } from "node:crypto";
function historyPath(cwd) {
  return path.join(os.homedir(), ".tria-cli", createHash("sha256").update(cwd).digest("hex") + ".json");
}

export function openProject() {
  const home = path.join(os.homedir(), ".tria-cli");
  fs.mkdirSync(home, { recursive: true, mode: 0o700 });
  const file = historyPath(process.cwd());
  let db = { sessions: [], choices: {}, recent: {} };
  let lastHash = null;
  const hash = (text) => createHash("sha256").update(text).digest("hex");
  const fileStat = fs.lstatSync(file, { throwIfNoEntry: false });
  if (fileStat && fileStat.isSymbolicLink())
    throw Error("Refusing symlinked project state file (" + file + ").");
  if (fileStat) {
    try {
      const raw = fs.readFileSync(file, "utf8");
      const parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed))
        throw Error("State root must be a JSON object.");
      lastHash = hash(raw);
      db = { sessions: [], choices: {}, recent: {}, ...parsed };
    } catch (e) {
      throw Error("Corrupt project state (" + file + "): " + e.message);
    }
  }
  const savePreferences = preferences(home, file, db);
  const library = workflowStore(home, file);
  Object.defineProperty(db, "flows", {
    value: library.flows,
    enumerable: false,
  });
  const saveChat = process.argv[2] === "--desktop-worker" && desktopHistory(file, db, lastHash);
  const save = () => {
    if (saveChat) {
      library.save();
      return saveChat();
    }
    const saveStat = fs.lstatSync(file, { throwIfNoEntry: false });
    if (saveStat && saveStat.isSymbolicLink())
      throw Error("Refusing symlinked project state file (" + file + ").");
    if (saveStat) {
      const currentHash = hash(fs.readFileSync(file, "utf8"));
      if (lastHash === null || currentHash !== lastHash)
        throw Error("Project state changed in another window. Restart Tria before saving.");
    }
    library.save();
    if (Array.isArray(db.sessions) && db.sessions.length > 50)
      db.sessions = db.sessions.slice(0, 50);
    const next = JSON.stringify(db);
    writeAtomic(file, next, 0o600);
    lastHash = hash(next);
  };
  return { db, save, savePreferences, refreshSessions: saveChat?.refresh, refreshFlows: library.refresh };
}
