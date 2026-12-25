const RULES = [
  [/^\s*(?:npm|pnpm|yarn|bun)\s+(?:install|i|add)\b/i, "low", "Installs dependencies, updates lockfile/package.json, and may run install scripts."],
  [/^\s*(?:npm|pnpm|yarn|bun)\s+(?:test|run\s+(?:test|typecheck|lint|build))\b/i, "low", "Runs a project script (tests, typecheck, lint, or build)."],
  [/^\s*git\s+(?:status|diff|log|show|branch)\b/i, "low", "Reads Git repository state without modifying files."],
  [/^\s*git\s+(?:commit|add|stash|checkout|switch)\b/i, "medium", "Updates Git working tree, index, or local commits."],
  [/^\s*git\s+(?:push|reset\s+--hard|clean\s+-[a-z]*f)\b/i, "high", "Pushes to a remote or permanently discards local work."],
  [/^\s*rm\s+-[a-z]*r[a-z]*f|\brm\s+-rf\b/i, "high", "Recursively deletes files without prompting."],
  [/^\s*rm\s+/i, "medium", "Deletes one or more files."],
  [/\bcurl\b[^|]*\|\s*(?:sh|bash|zsh)\b/i, "high", "Downloads and executes a remote shell script immediately."],
  [/^\s*sudo\b/i, "high", "Runs a command with elevated administrator privileges."],
  [/^\s*(?:pytest|cargo\s+test|go\s+test|node\s+--test)\b/i, "low", "Runs automated tests locally."],
  [/^\s*(?:prisma|drizzle-kit|alembic|rails\s+db:)\b/i, "medium", "Reads or modifies database schema or migrations."],
  [/^\s*(?:docker|kubectl)\s+/i, "medium", "Interacts with containers or cluster resources."],
];

export function explainCommand(command) {
  const cmd = String(command || "").trim();
  if (!cmd) return { summary: "Empty command.", risk: "low", classified: false };
  for (const [pattern, risk, summary] of RULES) {
    if (pattern.test(cmd)) return { summary, risk, classified: true };
  }
  return {
    summary: "Unclassified — review command carefully before approving.",
    risk: "medium",
    classified: false,
  };
}
