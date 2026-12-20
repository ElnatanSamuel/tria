import fs from "node:fs";
import path from "node:path";
import {
  spawn as start,
  spawnSync as sync,
  execFile as run,
} from "node:child_process";
import { promisify } from "node:util";

const packages = new Map([
  ["claude", "@anthropic-ai/claude-code"],
  ["codex", "@openai/codex"],
  ["gemini", "@google/gemini-cli"],
  ["npm", "npm"],
]);
function file(p) {
  try {
    return fs.statSync(p, { throwIfNoEntry: false })?.isFile();
  } catch {
    return false;
  }
}

// Resolve npm's JS entry directly. Never interpolate user input into cmd.exe.
export function windowsCommand(name, dirs) {
  for (const dir of dirs.filter((d) => path.isAbsolute(d))) {
    const exe = path.join(dir, name + ".exe");
    if (file(exe)) return [exe, []];
    if (!packages.has(name) || !file(path.join(dir, name + ".cmd"))) continue;
    const pkg = path.join(dir, "node_modules", packages.get(name));
    try {
      const { bin } = JSON.parse(
        fs.readFileSync(path.join(pkg, "package.json"), "utf8"),
      );
      const entry = path.resolve(
        pkg,
        typeof bin === "string" ? bin : bin[name],
      );
      if (!entry.startsWith(pkg + path.sep) || !file(entry)) continue;
      if (/\.exe$/i.test(entry)) return [entry, []];
      if (/\.[cm]?js$/i.test(entry)) return [process.execPath, [entry]];
    } catch {}
  }
}
export function resolveTool(name, dirs = process.env.PATH || "") {
  const list = dirs.split(path.delimiter);
  if (process.platform === "win32")
    return windowsCommand(
      name,
      list.map((d) => d.replace(/^"|"$/g, "")),
    );
  for (const dir of list) {
    if (!path.isAbsolute(dir)) continue;
    const target = path.join(dir, name);
    try {
      fs.accessSync(target, fs.constants.X_OK);
      if (file(target)) return [target, []];
    } catch {}
  }
}
function command(bin, args, options) {
  if (process.platform !== "win32" || path.isAbsolute(bin))
    return [bin, args, options];
  const resolved = resolveTool(bin);
  if (!resolved) throw Error(bin + " not found on PATH. Run /doctor.");
  const [program, prefix] = resolved;
  return [
    program,
    [...prefix, ...args],
    { ...options, detached: false, windowsHide: options?.stdio !== "inherit" },
  ];
}
export const spawn = (...params) => start(...command(...params));
export const spawnSync = (...params) => sync(...command(...params));
export const execTool = (...params) => promisify(run)(...command(...params));
