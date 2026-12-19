import fs from "node:fs";
import path from "node:path";
import os from "node:os";
export const root =
  process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), ".claude");
// Inspect only endpoint metadata. Claude resolves authentication and settings precedence.
export function claudeRoute() {
  const urls = [process.env.ANTHROPIC_BASE_URL];
  for (const f of [
    path.join(root, "settings.json"),
    path.join(root, "settings.local.json"),
    ".claude/settings.json",
    ".claude/settings.local.json",
  ]) {
    if (!fs.existsSync(f)) continue;
    try {
      const stat = fs.statSync(f);
      if (!stat.isFile() || stat.size > 256000)
        return "unverified Claude settings";
      const raw = fs.readFileSync(f, "utf8");
      const value = JSON.parse(raw)?.env?.ANTHROPIC_BASE_URL;
      if (value !== undefined && value !== null && value !== "") {
        if (typeof value !== "string") return "unverified Claude settings";
        urls.push(value);
      }
    } catch {
      return "unverified Claude settings";
    }
  }
  const hosts = new Set();
  for (const url of urls.filter(Boolean)) {
    try {
      const u = new URL(url);
      if (u.origin !== "https://api.anthropic.com")
        hosts.add(u.host || "custom endpoint");
    } catch {
      return "unverified Claude settings";
    }
  }
  return [...hosts].join(", ");
}
export function gatewayConfigured() {
  return Boolean(claudeRoute());
}
export function envFor(a) {
  const env = { ...process.env };
  if (a !== "agy")
    for (const k of Object.keys(env))
      if (/^(AGY_|ANTIGRAVITY_)/.test(k)) delete env[k];
  if (a !== "codex") {
    delete env.OPENAI_API_KEY;
    delete env.CODEX_API_KEY;
    delete env.OPENAI_BASE_URL;
    delete env.CODEX_BASE_URL;
  }
  if (!["agy", "gemini"].includes(a)) {
    delete env.GEMINI_API_KEY;
    delete env.GOOGLE_API_KEY;
    delete env.GEMINI_BASE_URL;
    delete env.GOOGLE_GEMINI_BASE_URL;
  }
  if (a !== "claude") delete env.CLAUDE_CODE_OAUTH_TOKEN;
  if (a !== "claude" && a !== "free") {
    for (const k of Object.keys(env)) if (/^ANTHROPIC_/.test(k)) delete env[k];
  } else {
    const custom = gatewayConfigured();
    if (a === "free" && !custom)
      throw Error(
        "No gateway detected. Use /claude for your standard Claude Code setup.",
      );
    if (custom) delete env.CLAUDE_CODE_OAUTH_TOKEN;
  }
  return env;
}
