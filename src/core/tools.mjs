import { savedEffort } from "../agents/effort.mjs";
import { policy } from "./project.mjs";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { envFor } from "../agents/profiles.mjs";
export const themes = {
  System: ["cyan", "green"],
  Dark: ["#8be4dd", "#b9b4ff"],
  Light: ["#00557e", "#6c3483"],
};
export const commands = {
  agent: "Switch coding agent",
  models: "Select model or enter an ID",
  effort: "Set reasoning effort for the selected model",
  workflow: "Build, manage or run workflows",
  parallel: "Run agents concurrently in git worktrees",
  usage: "Check tokens and limits",
  tasks: "Running tasks and queue · Ctrl+K",
  stop: "Stop current turn and pause queue",
  next: "Stop current turn and start next",
  queue: "Manage or remove queued prompts",
  copy: "Copy last question, answer or entire chat",
  mouse: "Toggle drag selection and wheel scrolling",
  doctor: "Check providers, sign-in and MCP",
  changes: "Show session changes",
  undo: "Review and restore a file from a turn",
  update: "Install from a trusted release folder",
  editor: "Select editor",
  open: "Open file in editor · Ctrl+E",
  search: "Find a saved chat",
  rename: "Name current chat",
  delete: "Delete current local chat",
  export: "Export chat to Markdown",
  resume: "Open history",
  clear: "Fresh chat · keep history",
  new: "Start fresh",
  attach: "Choose image, audio or dictation",
  voice: "Dictation · English, Amharic or Apple",
  transcribe: "Dictate a draft · Ctrl+R",
  auto: "Toggle audio routing",
  tools: "More tools & preferences",
  help: "All commands",
  exit: "Quit Tria",
};
export const settingsCommands = {
  mode: "Select permission mode",
  permissions: "View or revoke saved approvals",
  auth: "Sign in with a native CLI",
  improve: "Improve prompts before sending",
  rtk: "View command savings",
  themes: "Change colors",
  rules: "Project rules (TRIA.md)",
  mcp: "Agent MCP connections",
  ignore: "Exclude a path or glob (.triaignore)",
  context: "Pin extra notes for this chat",
  handoff: "Preview context shared on agent switch",
  checkpoint: "Save Git snapshot of tracked files",
  diff: "Inspect tracked changes",
  files: "Toggle touched files pane",
  sessions: "Show saved native threads",
  detach: "Start fresh provider sessions here",
  native: "Open saved Google chat in its native CLI",
};
export const roles = ["plan", "code", "review", "improve"];
export const rules = ["AGENTS.md", "CLAUDE.md", "GEMINI.md", "TRIA.md"];
export function readDoc(file, limit = 48000) {
  policy().assert(file);
  const stat = fs.lstatSync(file);
  if (!stat.isFile() || stat.size > limit)
    throw Error("Expected a regular text file under " + limit + " bytes.");
  return fs.readFileSync(file, "utf8");
}
export function skills() {
  const found = new Map(),
    guard = policy();
  for (const root of [process.cwd(), os.homedir()])
    for (const base of [
      ".tria/skills",
      ".agents/skills",
      ".claude/skills",
      ".gemini/skills",
      ".codex/skills",
      ".claude/commands",
    ]) {
      const dir = path.join(root, base);
      if (!fs.existsSync(dir) || guard.blocked(path.join(dir, "probe")))
        continue;
      const realDir = fs.realpathSync(dir);
      for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
        const name = ent.isDirectory()
          ? ent.name
          : ent.name.replace(/\.md$/, "");
        if (!/^[\w-]+$/.test(name) || found.has(name)) continue;
        const f = ent.isDirectory()
          ? path.join(dir, name, "SKILL.md")
          : path.join(dir, ent.name);
        if (
          !guard.blocked(f) &&
          f.endsWith(".md") &&
          fs.existsSync(f) &&
          fs.lstatSync(f).isFile()
        ) {
          const real = fs.realpathSync(f);
          if (!guard.blocked(real) && real.startsWith(realDir + path.sep))
            found.set(name, f);
        }
      }
    }
  return found;
}
export function mcpArgs(agent, op, name, url) {
  if (op === "list") return ["mcp", "list"];
  if (!/^[a-zA-Z][\w-]{0,60}$/.test(name || ""))
    throw Error("Use a server name like docs.");
  if (op === "remove") return ["mcp", "remove", name];
  if (op !== "add" || !url) throw Error("Use /mcp add NAME https://host/mcp");
  const u = new URL(url);
  if (
    (u.protocol !== "https:" &&
      !(
        u.protocol === "http:" &&
        ["localhost", "127.0.0.1"].includes(u.hostname)
      )) ||
    u.username ||
    u.password ||
    u.search ||
    u.hash
  )
    throw Error(
      "Use HTTPS or local HTTP without embedded credentials, query or fragment.",
    );
  if (agent === "agy") return ["mcp", "add", "--type", "http", name, u.href];
  if (agent === "codex") return ["mcp", "add", name, "--url", u.href];
  if (agent === "gemini")
    return ["mcp", "add", name, u.href, "--transport", "http"];
  if (agent === "claude" || agent === "free")
    return ["mcp", "add", "--transport", "http", name, u.href];
  throw Error("Use the native agy mcp setup for this version.");
}
export function redact(text) {
  return String(text ?? "")
    .replace(/https?:\/\/\S+/g, "[endpoint]")
    .replace(
      /(bearer\s+|[\w-]*(?:token|key|password|secret)[\w-]*["']?\s*[=: ]+\s*["']?)[^\s"',}]+/gi,
      "$1[hidden]",
    )
    .replace(
      /(authorization\s*:\s*basic\s+)[A-Za-z0-9+/=]+/gi,
      "$1[hidden]",
    )
    .replace(
      /\b(?:sk-(?:ant-|proj-)?|gh[pousr]_|github_pat_|AIza|AKIA[0-9A-Z]{4}|xox[bp]-|npm_)[A-Za-z0-9_-]{10,}/g,
      "[hidden]",
    );
}
export async function mcp(a, args, signal) {
  const cmd = a === "free" ? "claude" : a;
  const { stdout, stderr } = await promisify(execFile)(cmd, args, {
    signal,
    timeout: 25000,
    env: envFor(a),
  });
  return redact(stdout || stderr || "Done");
}
export function stages(db, agent, team) {
  const model = db.choices[agent] || "";
  const effort = savedEffort(db, agent, model);
  const current = { a: agent, model, ...(effort ? { effort } : {}) };
  const role = (r) => db.roles?.[r] || current;
  return [
    ...(db.improve && db.improve !== "off"
      ? [{ role: "improve", ...role("improve") }]
      : []),
    ...(team
      ? roles.slice(0, 3).map((r) => ({ role: r, ...role(r) }))
      : [{ role: "chat", ...current }]),
  ];
}
