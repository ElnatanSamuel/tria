import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { execFile } from "node:child_process";
export async function updateInstall(arg, ask) {
  const win = process.platform === "win32";
  const installer = win ? "install.mjs" : "install.sh";
  const home = fileURLToPath(new URL("../../", import.meta.url));
  const origin = path.join(home, ".source-dir");
  const source =
    arg ||
    (fs.existsSync(origin) ? fs.readFileSync(origin, "utf8").trim() : "");
  if (!source) throw Error("Use /update /path/to/extracted-release");
  const dir = fs.realpathSync(source);
  const pkg = JSON.parse(
    fs.readFileSync(path.join(dir, "package.json"), "utf8"),
  );
  if (pkg.name !== "tria" || !fs.existsSync(path.join(dir, installer)))
    throw Error("Choose an extracted Tria release.");
  const safeVersion = String(pkg.version || "").replace(/[\x00-\x1f\x7f]/g, "");
  if (
    (await ask({
      title:
        "Build and run " + installer + " from " +
        dir +
        " · " +
        safeVersion +
        "? Only continue with trusted source.",
      items: ["Cancel", "Install this release"],
    })) !== 1
  )
    return "Cancelled.";
  await promisify(execFile)(win ? process.execPath : "sh", [installer], {
    cwd: dir,
    env: {
      ...process.env,
      TRIA_RTK: "0",
    },
  });
  return "Installed " + pkg.version + ". Restart Tria.";
}
