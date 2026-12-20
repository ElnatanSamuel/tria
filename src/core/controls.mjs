import { supported } from "../agents/interaction.mjs";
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
// Full access belongs to one submission and is never a startup preference.
export function savedAccess(db, agent) {
  const mode = db.permissionMode;
  return mode !== "full" && supported(agent).includes(mode) ? mode : "manual";
}

export function cycle(agent, current) {
  const list = supported(agent).filter((mode) => mode !== "full");
  return list[(list.indexOf(current) + 1) % list.length];
}
export function stopGroup(child) {
  if (!child.pid || child.exitCode !== null || child.signalCode !== null)
    return;
  try {
    process.kill(-child.pid, "SIGTERM");
  } catch {
    return;
  }
  const timer = setTimeout(() => {
    try {
      process.kill(-child.pid, "SIGKILL");
    } catch {}
  }, 1500);
  timer.unref();
  // A child can exit while a command still holds its pipes open.
  child.once("close", () => clearTimeout(timer));
}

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
export function moveSelection(current, delta, count) {
  return count ? (current + delta + count) % count : 0;
}

export function queuedAccess(mode, queued) {
  return queued && mode === "full" ? "manual" : mode;
}
