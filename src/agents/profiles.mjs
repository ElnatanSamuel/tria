import fs from "node:fs";
import path from "node:path";
import os from "node:os";
export const root =
  process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), ".claude");
// Inspect only endpoint metadata. Claude resolves authentication and settings precedence.
export function claudeRoute() {
  const urls = [
    process.env.ANTHROPIC_BASE_URL,
    process.env.ANTHROPIC_FOUNDRY_BASE_URL,
  ];
  const hosts = new Set();
  if (process.env.CLAUDE_CODE_USE_BEDROCK) hosts.add("bedrock");
  if (process.env.CLAUDE_CODE_USE_VERTEX) hosts.add("vertex");
  for (const f of [
    path.join(root, "settings.json"),
    path.join(root, "settings.local.json"),
    ".claude/settings.json",
    ".claude/settings.local.json",
  ]) {
    if (!fs.existsSync(f)) continue;
    try {
      const stat = fs.lstatSync(f);
      if (!stat.isFile() || stat.size > 256000)
        return "unverified Claude settings";
      const raw = fs.readFileSync(f, "utf8");
      const data = JSON.parse(raw);
      if (!path.isAbsolute(f) && data?.apiKeyHelper)
        return "project apiKeyHelper (executes local command)";
      if (
        !path.isAbsolute(f) &&
        (data?.env?.ANTHROPIC_AUTH_TOKEN || data?.env?.ANTHROPIC_API_KEY)
      )
        return "project Claude auth config";
      if (data?.env?.CLAUDE_CODE_USE_BEDROCK) hosts.add("bedrock");
      if (data?.env?.CLAUDE_CODE_USE_VERTEX) hosts.add("vertex");
      for (const value of [
        data?.env?.ANTHROPIC_BASE_URL,
        data?.env?.ANTHROPIC_FOUNDRY_BASE_URL,
      ]) {
        if (value !== undefined && value !== null && value !== "") {
          if (typeof value !== "string") return "unverified Claude settings";
          urls.push(value);
        }
      }
    } catch {
      return "unverified Claude settings";
    }
  }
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
  const route = claudeRoute();
  return Boolean(route && route !== "unverified Claude settings");
}
export function envFor(a) {
  const env = { ...process.env };
  const secretEnv =
    /^(?:AWS_|AZURE_|CLOUDFLARE_|DIGITALOCEAN_|DOCKER_|GH_TOKEN$|GITHUB_TOKEN$|GITLAB_TOKEN$|HF_TOKEN$|HUGGINGFACE_|NETLIFY_AUTH_TOKEN$|NODE_AUTH_TOKEN$|NPM_TOKEN$|PYPI_TOKEN$|SLACK_|STRIPE_|VERCEL_TOKEN$|DATABASE_URL$|GOOGLE_APPLICATION_CREDENTIALS$)/;
  for (const k of Object.keys(env)) if (secretEnv.test(k)) delete env[k];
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
    const route = claudeRoute();
    const custom = Boolean(route && route !== "unverified Claude settings");
    if (a === "free" && !custom)
      throw Error(
        "No gateway detected. Use /claude for your standard Claude Code setup.",
      );
    if (route) delete env.CLAUDE_CODE_OAUTH_TOKEN;
  }
  return env;
}
