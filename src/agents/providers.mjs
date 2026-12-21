import { resolveTool } from "../core/process.mjs";
import path from "node:path";
import os from "node:os";
import { spawnSync } from "../core/process.mjs";
export const providers = {
  codex: { label: "Codex", pkg: "@openai/codex" },
  claude: { label: "Claude Code", pkg: "@anthropic-ai/claude-code" },
  agy: {
    label: "Antigravity",
    guide: "https://antigravity.google/docs/cli/getting-started/",
  },
  gemini: {
    label: "Gemini CLI",
    guide: "https://geminicli.com/docs/get-started/installation/",
  },
};
const prefix = path.join(os.homedir(), ".local", "share", "tria-providers");
export function detect(agent, dirs = process.env.PATH || "") {
  const name = agent === "free" ? "claude" : agent;
  return !!resolveTool(name, dirs);
}
export function includeLocalProviders() {
  const local =
    process.platform === "win32" ? prefix : path.join(prefix, "bin");
  const dirs = (process.env.PATH || "").split(path.delimiter).filter(Boolean);
  if (!dirs.includes(local)) {
    dirs.push(local);
    process.env.PATH = dirs.join(path.delimiter);
  }
}
export function installProvider(a, run = spawnSync) {
  const pkg = providers[a]?.pkg;
  if (!pkg) throw Error("Use the official installer.");
  const env = { ...process.env };
  for (const k of Object.keys(env))
    if (
      /^(ANTHROPIC_|OPENAI_|CLAUDE_|CODEX_|GEMINI_|GOOGLE_|ANTIGRAVITY_|AGY_)/.test(
        k,
      )
    )
      delete env[k];
  const result = run(
    "npm",
    [
      "install",
      "--global",
      "--prefix",
      prefix,
      "--include=optional",
      "--no-audit",
      "--no-fund",
      "--ignore-scripts",
      "--registry=https://registry.npmjs.org/",
      pkg + "@latest",
    ],
    { cwd: os.homedir(), env, stdio: "inherit" },
  );
  if (result.error || result.status !== 0)
    throw Error("Installation failed. Check npm output and retry /auth.");
}
