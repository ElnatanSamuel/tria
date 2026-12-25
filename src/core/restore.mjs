import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { createTwoFilesPatch } from "diff";
import { policy } from "./project.mjs";
import { writeAtomic } from "./write-atomic.mjs";

const MAX_POINTS = 20;
const MAX_BYTES = 25 * 1024 * 1024;
const sha256 = (data) => crypto.createHash("sha256").update(data).digest("hex");

function currentBranch(cwd) {
  try {
    return execFileSync("git", ["rev-parse", "--abbrev-ref", "HEAD"], {
      cwd,
      encoding: "utf8",
      timeout: 1500,
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
  } catch {
    return "";
  }
}

function storeDir(cwd, home = path.join(os.homedir(), ".tria-cli")) {
  const real = fs.existsSync(cwd) ? fs.realpathSync(cwd) : path.resolve(cwd);
  const key = sha256(real).slice(0, 16);
  return path.join(home, "restore", key);
}

function prune(dir) {
  const files = fs
    .readdirSync(dir)
    .filter((f) => f.endsWith(".json"))
    .map((f) => {
      const full = path.join(dir, f);
      try {
        const st = fs.statSync(full);
        return { full, size: st.size, mtime: st.mtimeMs };
      } catch {
        return null;
      }
    })
    .filter(Boolean)
    .sort((a, b) => b.mtime - a.mtime);
  let bytes = 0;
  files.forEach((entry, i) => {
    bytes += entry.size;
    if (i >= MAX_POINTS || bytes > MAX_BYTES) {
      try {
        fs.rmSync(entry.full, { force: true });
      } catch {}
    }
  });
}

export function saveRestorePoint(
  cwd,
  { label = "Snapshot", edits = [] },
  { home } = {},
) {
  const { blocked } = policy();
  const real = fs.realpathSync(cwd);
  const files = [];
  for (const edit of edits) {
    const rel = String(edit.path || edit.detail || "").replace(/\\/g, "/");
    if (!rel || path.isAbsolute(rel) || rel.split("/").includes("..")) continue;
    if (blocked(rel) || typeof edit.before !== "string") continue;
    const full = path.join(real, rel);
    let afterHash = null;
    try {
      const st = fs.lstatSync(full, { throwIfNoEntry: false });
      if (st?.isFile() && st.size <= 2 * 1024 * 1024) {
        afterHash = sha256(fs.readFileSync(full));
      }
    } catch {}
    files.push({
      path: rel,
      before: edit.before,
      beforeHash: sha256(edit.before),
      afterHash,
    });
  }
  if (!files.length) return null;
  const dir = storeDir(real, home);
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const id = `${Date.now()}-${crypto.randomUUID().slice(0, 8)}`;
  const branch = currentBranch(real);
  const point = {
    id,
    projectRoot: real,
    branch,
    label: String(label).slice(0, 120),
    at: Date.now(),
    files,
  };
  writeAtomic(path.join(dir, `${id}.json`), JSON.stringify(point), 0o600);
  prune(dir);
  return {
    id,
    projectRoot: real,
    branch,
    label: point.label,
    at: point.at,
    files: files.map((f) => f.path),
  };
}

export function listRestorePoints(cwd, { home } = {}) {
  const dir = storeDir(cwd, home);
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir)
    .filter((f) => f.endsWith(".json"))
    .map((f) => {
      try {
        const p = JSON.parse(fs.readFileSync(path.join(dir, f), "utf8"));
        return {
          id: p.id,
          projectRoot: p.projectRoot || "",
          branch: p.branch || "",
          label: p.label,
          at: p.at,
          files: (p.files || []).map((x) => x.path),
        };
      } catch {
        return null;
      }
    })
    .filter(Boolean)
    .sort((a, b) => b.at - a.at);
}

function resolveSafeTarget(cwd, relPath) {
  const { blocked } = policy();
  if (blocked(relPath)) throw Error(`Blocked path: ${relPath}`);
  const real = fs.realpathSync(cwd);
  const target = path.resolve(real, relPath);
  const rel = path.relative(real, target);
  if (!rel || rel.startsWith("..") || path.isAbsolute(rel))
    throw Error("Refusing to access outside the workspace.");
  if (fs.lstatSync(target, { throwIfNoEntry: false })?.isSymbolicLink())
    throw Error("Refusing to access a symlink.");
  let ancestor = path.dirname(target);
  while (!fs.existsSync(ancestor) && ancestor !== path.dirname(ancestor)) {
    ancestor = path.dirname(ancestor);
  }
  const realAncestor = fs.realpathSync(ancestor);
  if (realAncestor !== real && !realAncestor.startsWith(real + path.sep))
    throw Error("Refusing to access through a symlinked directory outside the workspace.");
  return { real, target };
}

export function diffRestoreFile(cwd, id, relPath, { home } = {}) {
  if (!id || /[/\\]|\.\./.test(id)) throw Error("Invalid restore point ID.");
  const dir = storeDir(cwd, home);
  const file = path.join(dir, `${id}.json`);
  if (!fs.existsSync(file)) throw Error("Restore point not found.");
  const point = JSON.parse(fs.readFileSync(file, "utf8"));
  const entry = (point.files || []).find((x) => x.path === relPath);
  if (!entry) throw Error(`File not in restore point: ${relPath}`);
  const { target } = resolveSafeTarget(cwd, entry.path);
  const current =
    fs.lstatSync(target, { throwIfNoEntry: false })?.isFile()
      ? fs.readFileSync(target, "utf8")
      : "";
  return createTwoFilesPatch(entry.path, entry.path, current, entry.before, "current", "restore");
}

export function applyRestoreFile(cwd, id, relPath, { home, force = false } = {}) {
  if (!id || /[/\\]|\.\./.test(id)) throw Error("Invalid restore point ID.");
  const dir = storeDir(cwd, home);
  const file = path.join(dir, `${id}.json`);
  if (!fs.existsSync(file)) throw Error("Restore point not found.");
  const point = JSON.parse(fs.readFileSync(file, "utf8"));
  const real = fs.realpathSync(cwd);
  if (point.projectRoot && point.projectRoot !== real) {
    throw Error(
      `Project mismatch: restore point belongs to ${point.projectRoot}, not ${real}.`,
    );
  }
  const branch = currentBranch(real);
  if (!force && point.branch && branch && point.branch !== branch) {
    throw Error(
      `Conflict: branch mismatch (saved on "${point.branch}", currently on "${branch}"). Pass force to overwrite.`,
    );
  }
  const entry = (point.files || []).find((x) => x.path === relPath);
  if (!entry) throw Error(`File not in restore point: ${relPath}`);
  const { target } = resolveSafeTarget(cwd, entry.path);
  if (!force && entry.afterHash && fs.existsSync(target)) {
    const currentHash = sha256(fs.readFileSync(target));
    if (currentHash !== entry.afterHash && currentHash !== entry.beforeHash) {
      throw Error(
        `Conflict: ${entry.path} changed after this restore point. Pass force to overwrite.`,
      );
    }
  }
  fs.mkdirSync(path.dirname(target), { recursive: true });
  writeAtomic(target, entry.before);
  return { path: entry.path, restored: true };
}
