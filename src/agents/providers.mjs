import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { spawnSync } from "node:child_process";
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
  return dirs.split(path.delimiter).some((d) => {
    if (!path.isAbsolute(d)) return false;
    try {
      const f = path.join(d, name);
      fs.accessSync(f, fs.constants.X_OK);
      return fs.statSync(f).isFile();
    } catch {
      return false;
    }
  });
}
export function includeLocalProviders() {
  const local = path.join(prefix, "bin");
  if (!process.env.PATH.split(path.delimiter).includes(local))
    process.env.PATH += path.delimiter + local;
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
