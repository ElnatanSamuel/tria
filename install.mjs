import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { resolveTool } from "./src/core/process.mjs";

const source = fileURLToPath(new URL("./", import.meta.url));
function run(bin, args, cwd, env = process.env) {
  const r = spawnSync(bin, args, { stdio: "inherit", cwd, env });
  if (r.error) throw r.error;
  if (r.status !== 0)
    throw Error(path.basename(bin) + " failed (" + r.status + ").");
}
if (process.platform !== "win32") {
  run("sh", ["install.sh"], source);
} else {
  if (Number(process.versions.node.split(".")[0]) < 22)
    throw Error("Install Node.js 22 or newer.");
  const npm = resolveTool("npm");
  if (!npm) throw Error("Install Node.js with npm and reopen your terminal.");
  const root = path.join(process.env.LOCALAPPDATA, "Tria");
  const bin = path.join(root, "bin");
  fs.mkdirSync(bin, { recursive: true });
  const launcher = path.join(bin, "tria.cmd");
  const marker = "@rem Tria managed launcher";
  if (
    fs.existsSync(launcher) &&
    !fs.readFileSync(launcher, "utf8").startsWith(marker)
  )
    throw Error("Another tria.cmd exists. Leaving it alone.");
  const stage = fs.mkdtempSync(path.join(root, "release-"));
  let switched = false;
  try {
    for (const file of ["package.json", "package-lock.json", "src", "tests"])
      fs.cpSync(path.join(source, file), path.join(stage, file), {
        recursive: true,
      });
    const ci = (...args) =>
      run(npm[0], [...npm[1], "ci", "--no-audit", "--no-fund", ...args], stage);
    ci();
    run(process.execPath, ["src/build.mjs"], stage);
    ci("--omit=dev", "--ignore-scripts");
    run(process.execPath, ["tests/run.mjs"], stage);
    fs.writeFileSync(path.join(stage, ".source-dir"), source);
    const temp = path.join(stage, "tria.cmd");
    fs.writeFileSync(
      temp,
      marker +
        '\r\n@"' +
        process.execPath.replaceAll("%", "%%") +
        '" "%~dp0..\\' +
        path.basename(stage) +
        '\\dist\\ui\\tria.mjs" %*\r\n',
    );
    fs.renameSync(temp, launcher);
    switched = true;
    const current = path.basename(stage);
    for (const entry of fs.readdirSync(root, { withFileTypes: true })) {
      if (entry.isDirectory() && entry.name.startsWith("release-") && entry.name !== current) {
        try {
          fs.rmSync(path.join(root, entry.name), { recursive: true, force: true });
        } catch {}
      }
    }
    if (!process.argv.includes("--no-path")) {
      run(
        path.join(
          process.env.SystemRoot,
          "System32",
          "WindowsPowerShell",
          "v1.0",
          "powershell.exe",
        ),
        [
          "-NoProfile",
          "-NonInteractive",
          "-Command",
          `
        $ErrorActionPreference='Stop'
        $p=[Environment]::GetEnvironmentVariable('Path','User')
        if (($p -split ';') -notcontains $env:TRIA_BIN) {
          [Environment]::SetEnvironmentVariable('Path', ($env:TRIA_BIN+';'+$p), 'User')
        }`,
        ],
        stage,
        { ...process.env, TRIA_BIN: bin },
      );
    }
    if (process.env.TRIA_FONTS === "1") {
      try {
        run(process.execPath, ["src/fonts/install.mjs"], stage);
      } catch {
        console.warn("Ethiopic font setup incomplete. Tria is installed.");
      }
    }
    if (!process.env.TRIA_FONTS) console.log("Optional: /fonts in Tria installs the Ethiopic font and configures VS Code terminal fallbacks.");
    console.log("Installed. Reopen your terminal or run " + launcher);
  } finally {
    if (!switched) fs.rmSync(stage, { recursive: true, force: true });
  }
}
