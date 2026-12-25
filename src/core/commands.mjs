export const commands = {
  agent: "Switch provider",
  paste: "Attach clipboard image · Ctrl+V",
  api: "Use Chat Completions · configure with tria --api",
  agents: "Run or create specialists",
  harness: "Alias for /agent",
  agy: "Switch to Antigravity",
  codex: "Switch to Codex",
  claude: "Switch to Claude Code",
  gemini: "Switch to Gemini CLI",
  free: "Custom Gateway · experimental",
  models: "Select model or enter an ID",
  "auto-model": "Toggle automatic agent, model & effort switching",
  effort: "Set reasoning effort for the selected model",
  workflow: "Build, manage or run workflows",
  build: "Plan, implement, verify, and review a feature",
  fix: "Reproduce, fix, and verify a bug",
  ship: "Check build, tests, security, and release readiness",
  parallel: "Run different tasks in Git worktrees",
  usage: "Remaining quota, resets and tokens · /usage local",
  economy: "Toggle token-saving Economy mode",
  "agy-context": "Choose native or minimal Antigravity defaults",
  tasks: "Running tasks and queue · Ctrl+K",
  stop: "Stop current turn and pause queue",
  next: "Stop current turn and start next",
  queue: "Manage or remove queued prompts",
  copy: "Copy last question, answer or entire chat",
  mouse: "Use Tria drag-to-copy or native selection",
  doctor: "Check providers, sign-in and MCP",
  changes: "Show session changes",
  git: "Git branches, worktrees, safe commit & CI/CD",
  db: "Database schema, SQL query & endpoint tester",
  verify: "Run repo checks and record evidence",
  preview: "Start local dev server or capture a screenshot",
  undo: "Review and restore a file from a turn",
  restore: "List or restore saved checkpoints",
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
  record: "Record mic audio & attach clip",
  auto: "Toggle audio routing",
  tools: "More tools & preferences",
  help: "All commands",
  exit: "Quit Tria",
};
export const settingsCommands = {
  mode: "Select permission mode",
  permissions: "View or revoke saved approvals",
  auth: "Check provider accounts, sign in or log out",
  setup: "Quick starter setup (role, CLI or API, local-only privacy)",
  improve: "Prompt improvement · experimental",
  rtk: "View command savings",
  fonts: "Set up Ethiopic fonts for Amharic",
  rules: "Project rules (TRIA.md)",
  mcp: "Agent MCP connections",
  ignore: "Exclude a path or glob (.triaignore)",
  context: "Pin extra notes for this chat",
  inject: "Insert context mid-task without restarting (or prefix ++)",
  handoff: "Preview context shared on agent switch",
  checkpoint: "Save Git snapshot of tracked files",
  diff: "Inspect tracked changes",
  files: "Toggle touched files pane",
  sessions: "Show saved native threads",
  detach: "Start fresh provider sessions here",
  native: "Open saved Google chat in its native CLI",
};
export const toolNames = ["parallel", ...Object.keys(settingsCommands)];
export const toolItems = toolNames.map(
  (k) => ("/" + k).padEnd(13) + (settingsCommands[k] || commands[k]),
);
export const primary = [
  "agent",
  "models",
  "workflow",
  "parallel",
  "git",
  "db",
  "agents",
  "attach",
  "tasks",
  "usage",
  "economy",
  "resume",
  "clear",
  "tools",
];
export function slashMatches(line, commands, skillNames = []) {
  if (!/^\/[\w-]*$/.test(line)) return [];
  const prefix = line.slice(1);
  if (!prefix) return primary;
  const names = [
    ...new Set([...primary, ...Object.keys(commands), ...skillNames]),
  ];
  return names
    .filter((n) => n.startsWith(prefix))
    .sort((a, b) => Number(b === prefix) - Number(a === prefix));
}

// Commands that expect trailing arguments/text rather than running immediately on Enter.
export const argCommands = new Set([
  "open",
  "search",
  "rename",
  "ignore",
  "context",
  "inject",
  "mcp",
  "preview",
  "api",
]);

// A trailing space separates completion from execution in both composers.
export const commandDraft = (name) => "/" + name + " ";
export const slashToken = (line) => /^\/[\w-]*(?=\s|$)/.exec(line)?.[0] || "";
