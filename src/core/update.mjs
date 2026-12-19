import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { execFile } from "node:child_process";
export async function updateInstall(arg, ask) {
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
  if (pkg.name !== "tria" || !fs.existsSync(path.join(dir, "install.sh")))
    throw Error("Choose an extracted Tria release.");
  if (
    (await ask({
      title:
        "Build and run install.sh from " +
        dir +
        " · " +
        pkg.version +
        "? Only continue with trusted source.",
      items: ["Cancel", "Install this release"],
    })) !== 1
  )
    return "Cancelled.";
  await promisify(execFile)("sh", ["./install.sh"], {
    cwd: dir,
    env: {
      ...process.env,
      TRIA_RTK: "0",
      TRIA_WINDOW: fs.existsSync(path.join(home, "node_modules/@xterm/xterm"))
        ? "1"
        : "0",
    },
  });
  return "Installed " + pkg.version + ". Restart Tria.";
}
