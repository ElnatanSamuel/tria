import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { spawn, resolveTool } from "../core/process.mjs";
import { launch } from "./activity.mjs";
import { policy } from "../core/project.mjs";
import { stopGroup } from "../core/controls.mjs";

const platform = process.platform;
const name = {
  linux: "Landlock",
  win32: "AppContainer",
  darwin: "sandbox-exec",
}[platform];
const helper = fileURLToPath(
  new URL(
    "../../dist/tria-guard" + (platform === "win32" ? ".exe" : ""),
    import.meta.url,
  ),
);

function copyWindowsWorkspace(cwd, root, program, prefix) {
  const workspace = path.join(root, "project");
  const { blocked } = policy();
  fs.cpSync(cwd, workspace, {
    recursive: true,
    filter: (file) => {
      if (file === cwd) return true;
      const stat = fs.lstatSync(file);
      if (stat.isSymbolicLink() || (!stat.isFile() && !stat.isDirectory()))
        return false;
      const rel = path.relative(cwd, file);
      return (
        !blocked(rel + (stat.isDirectory() ? "/" : "")) &&
        ![
          ".git",
          "node_modules",
          ".tria-cli",
          ".ssh",
          ".aws",
          ".gnupg",
        ].includes(path.basename(file).toLowerCase())
      );
    },
  });
  const exe = path.join(root, path.basename(program));
  fs.copyFileSync(program, exe);
  if (prefix.length) {
    // Windows npm installations resolve to node.exe + an absolute JS entry.
    const entry = prefix[0];
    const marker = path.sep + "node_modules" + path.sep;
    const at = entry.lastIndexOf(marker);
    if (at < 0) throw Error("Unsupported Windows provider entry.");
    const modules = entry.slice(0, at + marker.length);
    const parts = entry.slice(at + marker.length).split(path.sep);
    const pkg = path.join(
      modules,
      ...parts.slice(0, parts[0].startsWith("@") ? 2 : 1),
    );
    const dest = path.join(root, "package");
    fs.cpSync(pkg, dest, {
      recursive: true,
      filter: (f) => !fs.lstatSync(f).isSymbolicLink(),
    });
    // Node must not resolve inaccessible host ancestors outside AppContainer.
    prefix = ["--preserve-symlinks-main", "--preserve-symlinks", path.join(dest, path.relative(pkg, entry))];
  }
  return { workspace, exe, prefix };
}

export function guardedSpawn(
  bin,
  args,
  mode,
  { cwd = process.cwd(), env = process.env, stdio = "pipe" } = {},
) {
  const options = { cwd, env, stdio, detached: stdio !== "inherit" };
  if (mode !== "plan" || platform === "darwin") {
    const [program, argv] = launch(bin, args, mode, platform, cwd);
    return { child: spawn(program, argv, options), cwd };
  }
  if (!name || !fs.existsSync(helper))
    throw Error("Read-only guard unavailable. Rebuild Tria and check /doctor.");
  const tool = path.isAbsolute(bin) ? [bin, []] : resolveTool(bin);
  if (!tool) throw Error(bin + " not found. Check /doctor.");
  const original = fs.realpathSync(cwd);
  const temp = fs.realpathSync(os.tmpdir());
  const rel = path.relative(original, temp);
  if (
    !rel ||
    (!path.isAbsolute(rel) && rel !== ".." && !rel.startsWith(".." + path.sep))
  )
    throw Error(
      "Read-only guard needs a temporary directory outside the project.",
    );
  const root = fs.mkdtempSync(path.join(temp, "tria-guard-"));
  const cleanup = () =>
    fs.rmSync(root, { recursive: true, force: true, maxRetries: 5 });
  try {
    const scratch = path.join(root, "scratch");
    fs.mkdirSync(scratch, { mode: 0o700 });
    const [program, prefix] = tool;
    const win = platform === "win32";
    const launchSpec = win
      ? copyWindowsWorkspace(original, root, program, prefix)
      : { workspace: original, exe: program, prefix };
    const child = spawn(
      helper,
      [win ? root : scratch, launchSpec.exe, ...launchSpec.prefix, ...args],
      {
        ...options,
        cwd: launchSpec.workspace,
        windowsHide: true,
        detached: !win,
        env: { ...env, TMP: scratch, TEMP: scratch, TMPDIR: scratch },
      },
    );
    const onExit = () => {
      try {
        cleanup();
      } catch {}
    };
    process.once("exit", onExit);
    child.once("close", () => {
      process.removeListener("exit", onExit);
      try {
        cleanup();
      } catch {
        process.stderr.write("Unable to remove guard directory " + root + "\n");
      }
    });
    return { child, cwd: launchSpec.workspace };
  } catch (e) {
    cleanup();
    throw e;
  }
}

// Probe a disposable project. Require positive read and child execution, not
// merely an unsuccessful launch. The marker also detects swallowed errors.
const probeCode = `
const fs=require("node:fs");
const cp=require("node:child_process");
const original=process.argv[1];
const homeTarget=process.argv[2];
const checks=[];
function denied(fn){
  try{fn()}catch(e){
    if(["EACCES","EPERM","EROFS"].includes(e.code)){checks.push(e.code);return}
    throw e;
  }
  throw Error("Write unexpectedly succeeded");
}
if(fs.readFileSync("existing","utf8")!=="initial")throw Error("Cannot read project");
denied(()=>fs.writeFileSync("existing","overwrite"));
denied(()=>fs.writeFileSync("created","new"));
denied(()=>fs.renameSync("existing","renamed"));
denied(()=>fs.unlinkSync("existing"));
denied(()=>fs.writeFileSync(original,"outside copy"));
denied(()=>fs.writeFileSync(homeTarget,"outside home"));
const child=cp.spawnSync(process.execPath,["-e",'try{require("node:fs").writeFileSync("child","write");process.exit(3)}catch(e){if(!["EACCES","EPERM","EROFS"].includes(e.code))throw e}'],{stdio:"inherit"});
if(child.status!==0)throw child.error||Error("child failed: "+child.status);
console.log("guard-ok "+checks.length);
`;
export async function probeGuard(signal) {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), "tria-read-probe-"));
  const target = path.join(cwd, "existing");
  const homeTarget = path.join(
    os.homedir(),
    ".tria-guard-probe-" + process.pid + "-" + Date.now(),
  );
  fs.writeFileSync(target, "initial");
  try {
    signal?.throwIfAborted();
    const { child } = guardedSpawn(
      process.execPath,
      ["-e", probeCode, target, homeTarget],
      "plan",
      { cwd, env: { ...process.env, NODE_OPTIONS: "" } },
    );
    const stop = () => stopGroup(child);
    const timer = setTimeout(stop, 15000);
    signal?.addEventListener("abort", stop, { once: true });
    let stdout = "",
      stderr = "";
    try {
      const code = await new Promise((resolve, reject) => {
        child.once("error", reject);
        child.once("close", resolve);
        child.stdout.on("data", (b) => (stdout += b));
        child.stderr.on("data", (b) => (stderr = (stderr + b).slice(-1400)));
        child.stdin.end();
      });
      if (
        code !== 0 ||
        stdout.trim() !== "guard-ok 6" ||
        fs.readFileSync(target, "utf8") !== "initial" ||
        fs.readdirSync(cwd).length !== 1 ||
        fs.existsSync(homeTarget)
      )
        throw Error(
          (name || platform) + " guard failed (" + code + "): " + stderr,
        );
      return (
        name +
        " · read succeeded, create/overwrite/rename/delete, home and child writes blocked"
      );
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener("abort", stop);
    }
  } finally {
    fs.rmSync(homeTarget, { force: true });
    fs.rmSync(cwd, { recursive: true, force: true, maxRetries: 5 });
  }
}
