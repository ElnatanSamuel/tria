import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";

export function writeAtomic(file, content, mode) {
  const temp = path.join(
    path.dirname(file),
    ".tria-tmp-" + process.pid + "-" + randomUUID(),
  );
  fs.writeFileSync(temp, content, {
    flag: "wx",
    ...(mode === undefined ? {} : { mode }),
  });
  try {
    if (mode !== undefined) fs.chmodSync(temp, mode & 0o777);
    for (let i = 0; ; i++) {
      try {
        fs.renameSync(temp, file);
        break;
      } catch (err) {
        if (
          process.platform === "win32" &&
          (err.code === "EPERM" || err.code === "EBUSY") &&
          i < 3
        ) {
          Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 15 * (i + 1));
          continue;
        }
        throw err;
      }
    }
  } catch (err) {
    fs.rmSync(temp, { force: true });
    throw err;
  }
}
