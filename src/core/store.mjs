import { preferences } from "./preferences.mjs";
import { workflowStore } from "./flow-store.mjs";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { createHash, randomUUID } from "node:crypto";
export function openProject() {
  const home = path.join(os.homedir(), ".tria-cli");
  fs.mkdirSync(home, { recursive: true, mode: 0o700 });
  const file = path.join(
    home,
    createHash("sha256").update(process.cwd()).digest("hex") + ".json",
  );
  let db = { sessions: [], choices: {}, recent: {} };
  let lastHash = null;
  const hash = (text) => createHash("sha256").update(text).digest("hex");
  if (fs.existsSync(file)) {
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
  const save = () => {
    if (fs.existsSync(file)) {
      const currentHash = hash(fs.readFileSync(file, "utf8"));
      if (lastHash === null || currentHash !== lastHash)
        throw Error("Project state changed in another window. Restart Tria before saving.");
    }
    library.save();
    if (Array.isArray(db.sessions) && db.sessions.length > 50)
      db.sessions = db.sessions.slice(-50);
    const next = JSON.stringify(db);
    const temp = file + "." + randomUUID();
    fs.writeFileSync(temp, next, { flag: "wx", mode: 0o600 });
    try {
      fs.renameSync(temp, file);
      lastHash = hash(next);
    } catch (e) {
      fs.rmSync(temp, { force: true });
      throw e;
    }
  };
  return { db, save, savePreferences, refreshFlows: library.refresh };
}
