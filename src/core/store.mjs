import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { createHash } from "node:crypto";
export function openProject() {
  const home = path.join(os.homedir(), ".tria-cli");
  fs.mkdirSync(home, { recursive: true });
  const file = path.join(
    home,
    createHash("sha256").update(process.cwd()).digest("hex") + ".json",
  );
  const db = fs.existsSync(file)
    ? JSON.parse(fs.readFileSync(file, "utf8"))
    : { sessions: [], choices: {}, recent: {} };
  const save = () => {
    const temp = file + "." + process.pid;
    fs.writeFileSync(temp, JSON.stringify(db));
    fs.renameSync(temp, file);
  };
  return { db, save };
}
