// Only commands whose handlers do not replace the active session or turn.
const immediate = new Set([
  "/tools",
  "/paste",
  "/fonts",
  "/settings",
  "/copy",
  "/mouse",
  "/files",
  "/help",
  "/tasks",
  "/attach",
  "/transcribe",
  "/record",
  "/voice",
  "/queue",
  "/inject",
  "/stop",
  "/next",
  "/changes",
  "/sessions",
  "/open",
  "/editor",
  "/tree",
  "/skills",
  "/rename",
  "/export",
  "/permissions",
  "/handoff",
]);
const checks = new Set(["/usage", "/doctor", "/rtk", "/diff"]);
export function commandRoute(cmd, arg = "") {
  if (checks.has(cmd) || (cmd === "/mcp" && /^(list|test(?:\s.*)?)$/.test(arg)))
    return "background";
  if (
    immediate.has(cmd) ||
    (!arg && ["/context", "/ignore", "/mcp"].includes(cmd))
  )
    return "immediate";
  return "turn";
}

export class BackgroundTasks {
  jobs = new Map();
  serial = 0;
  async run(label, run, report, changed) {
    const id = ++this.serial;
    const owner = new AbortController();
    const job = { id, label, started: Date.now(), stop: () => owner.abort() };
    this.jobs.set(id, job);
    changed();
    try {
      const result = await run(owner.signal);
      if (!owner.signal.aborted) report(...result);
    } catch (error) {
      if (!owner.signal.aborted) report(label, error.message);
    } finally {
      this.jobs.delete(id);
      changed();
    }
  }
  stopAll() {
    for (const job of this.jobs.values()) job.stop();
  }
}
