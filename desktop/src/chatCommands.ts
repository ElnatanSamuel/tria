import {
  commands,
  settingsCommands,
  slashMatches,
} from "../../src/core/commands.mjs";

export const catalog: Record<string, string> = {
  ...commands,
  ...settingsCommands,
  tools: "Browse chat commands",
};

// Dedicated desktop controls stay available as typed shortcuts.
const hidden = new Set([
  "settings",
  "paste",
  "agent",
  "agents",
  "harness",
  "agy",
  "codex",
  "claude",
  "gemini",
  "free",
  "api",
  "models",
  "effort",
  "editor",
  "permissions",
  "auth",
  "setup",
  "agy-context",
  "improve",
  "context",
  "rules",
  "ignore",
  "mcp",
  "auto",
  "voice",
  "fonts",
  "usage",
  "doctor",
  "rtk",
  "mouse",
]);

export function chatMatches(line: string, extras: string[]) {
  if (hidden.has(line.slice(1))) return [];
  const matches = slashMatches(line, catalog, extras);
  const names =
    line === "/"
      ? new Set([...matches, ...Object.keys(catalog), ...extras])
      : matches;
  return Array.from(names).filter((name) => !hidden.has(name));
}
