import { workflowStore } from "./flow-store.mjs";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { createHash } from "node:crypto";
export function openProject() {
  const home = path.join(os.homedir(), ".tria-cli");
  fs.mkdirSync(home, { recursive: true, mode: 0o700 });
  const file = path.join(
    home,
    createHash("sha256").update(process.cwd()).digest("hex") + ".json",
  );
  let db = { sessions: [], choices: {}, recent: {} };
  if (fs.existsSync(file)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(file, "utf8"));
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed))
        throw Error("State root must be a JSON object.");
      db = { sessions: [], choices: {}, recent: {}, ...parsed };
    } catch (e) {
      throw Error("Corrupt project state (" + file + "): " + e.message);
    }
  }
  const library = workflowStore(home, file);
  Object.defineProperty(db, "flows", {
    value: library.flows,
    enumerable: false,
  });
  const save = () => {
    library.save();
    const temp = file + "." + process.pid;
    fs.writeFileSync(temp, JSON.stringify(db), { mode: 0o600 });
    fs.renameSync(temp, file);
  };
  return { db, save, refreshFlows: library.refresh };
}
