import fs from "node:fs";
import path from "node:path";
import { directory } from "./project-index.mjs";
import ignore from "ignore";

export const policyFile = ".triaignore";
const defaults = [
  ".git/",
  "node_modules/",
  ".next/",
  ".expo/",
  ".turbo/",
  ".cache/",
  "coverage/",
  "target/",
  ".env",
  ".env.*",
  "*.key",
  "*.pem",
  ".ssh/",
  ".aws/",
  ".tria-cli/",
  ".tria/tmp/",
  ".DS_Store",
  "dist/",
  "build/",
  ".venv/",
  "__pycache__/",
  "*.min.js",
  "*.min.css",
  "*.map",
  "package-lock.json",
  "yarn.lock",
  "pnpm-lock.yaml",
  "bun.lockb",
];
const protectedPaths = [
  ".git/",
  ".env",
  ".env.*",
  "*.key",
  "*.pem",
  ".ssh/",
  ".aws/",
  ".tria-cli/",
  ".tria/tmp/",
];
const starter = defaults
  .filter((rule) => !protectedPaths.includes(rule))
  .join("\n");
export const ignoreHeader = "# Tria custom exclusions v1";
export function exclusionSettings() {
  const original = fs.existsSync(policyFile) ? lines(policyFile) : null;
  const content = original?.startsWith(ignoreHeader + "\n")
    ? original.slice(ignoreHeader.length + 1)
    : [starter, original].filter(Boolean).join("\n");
  return { original, content, starter, protectedPaths };
}
function lines(name) {
  if (!fs.existsSync(name)) return "";
  const stat = fs.lstatSync(name);
  if (!stat.isFile() || stat.size > 256000)
    throw Error("Invalid ignore file: " + name);
  return fs.readFileSync(name, "utf8");
}
export function exclude(pattern) {
  if (!pattern || /[\r\n]/.test(pattern) || pattern.startsWith("!"))
    throw Error("Use a path or glob, e.g. /ignore private/");
  lines(policyFile);
  fs.appendFileSync(policyFile, "\n" + pattern + "\n");
}
export function policy() {
  const { content: custom } = exclusionSettings();
  const matcher = ignore()
    .add(lines(".gitignore"))
    .add(custom)
    .add(protectedPaths);
  const cwd = process.cwd();
  const realCwd = fs.realpathSync(cwd);
  const blocked = (f) => {
    const abs = path.resolve(f);
    const check = (rel) =>
      matcher.ignores(rel) ||
      (!rel.endsWith("/") && matcher.ignores(rel + "/"));
    for (const base of cwd === realCwd ? [cwd] : [cwd, realCwd]) {
      const rel = path.relative(base, abs).split(path.sep).join("/");
      if (!rel) return false;
      if (!path.isAbsolute(rel) && !rel.startsWith("../") && rel !== "..")
        return check(rel);
    }
    const normalized = abs
      .slice(path.parse(abs).root.length)
      .split(path.sep)
      .filter(Boolean)
      .join("/");
    return Boolean(normalized && check(normalized));
  };
  return {
    blocked,
    custom: [...protectedPaths, custom].join("\n"),
    patterns: custom,
    assert(f) {
      if (blocked(f) || blocked(fs.realpathSync(f)))
        throw Error("Excluded by project ignore rules.");
    },
  };
}
export function tree(request = "") {
  const terms = new Set(request.toLowerCase().match(/[a-z0-9_-]{3,}/g)?.slice(0, 100));
  const relevant = name => terms.size && name.toLowerCase().split(".").some(t => terms.has(t));
  const { blocked } = policy(),
    out = ["."];
  function walk(dir, depth) {
    if (depth >= 4 || out.length >= 80) return;
    for (const item of directory(fs.realpathSync(dir)).slice()
      .sort(
        (a, b) =>
          Number(relevant(b.name)) - Number(relevant(a.name)) ||
          Number(b.isDirectory()) - Number(a.isDirectory()) ||
          a.name.localeCompare(b.name),
      )) {
      if (out.length >= 80) return;
      const f = path.join(dir, item.name);
      if (
        item.isSymbolicLink() ||
        blocked(f) ||
        (blocked(path.join(f, ".probe")) && item.isDirectory())
      )
        continue;
      out.push(
        "  ".repeat(depth) +
          "├─ " +
          item.name +
          (item.isDirectory() ? "/" : ""),
      );
      if (item.isDirectory()) walk(f, depth + 1);
    }
  }
  walk(".", 0);
  return out.join("\n") + (out.length >= 80 ? "\n… limited to 80 entries" : "");
}
