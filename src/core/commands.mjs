export const commands = {
  agent: "Switch coding CLI",
  agents: "Run or create specialist agents",
  harness: "Alias for /agent",
  agy: "Switch to Antigravity",
  codex: "Switch to Codex",
  claude: "Switch to Claude Code",
  gemini: "Switch to Gemini CLI",
  free: "Custom Gateway · experimental",
  models: "Select model or enter an ID",
  effort: "Set reasoning effort for the selected model",
  workflow: "Build, manage or run workflows",
  parallel: "Run different tasks in Git worktrees",
  usage: "Remaining quota, resets and tokens · /usage local",
  budget: "Set session token warnings",
  "agy-context": "Choose native or minimal Antigravity defaults",
  tasks: "Running tasks and queue · Ctrl+K",
  stop: "Stop current turn and pause queue",
  next: "Stop current turn and start next",
  queue: "Manage or remove queued prompts",
  copy: "Copy last question, answer or entire chat",
  mouse: "Use Tria drag-to-copy or native selection",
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
  auth: "Check provider accounts, sign in or log out",
  improve: "Prompt improvement · experimental",
  rtk: "View command savings",
  fonts: "Set up Ethiopic fonts for Amharic",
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
export const toolNames = ["parallel", ...Object.keys(settingsCommands)];
export const toolItems = toolNames.map(
  (k) => ("/" + k).padEnd(13) + (settingsCommands[k] || commands[k]),
);
export const primary = [
  "agent",
  "models",
  "workflow",
  "parallel",
  "agents",
  "attach",
  "tasks",
  "usage",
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
