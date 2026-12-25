import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import { redact } from "./tools.mjs";
import { writeAtomic } from "./write-atomic.mjs";

const CHECKPOINT_REL = path.join(".tria", "run-checkpoint.json");

export function saveStageCheckpoint(cwd, data) {
  const file = path.join(cwd, CHECKPOINT_REL);
  const dir = path.dirname(file);
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const existing = fs.lstatSync(file, { throwIfNoEntry: false });
  if (existing && existing.isSymbolicLink()) {
    throw Error("Refusing to write checkpoint through a symbolic link.");
  }
  const payload = {
    runId: String(data.runId || ""),
    stageIndex: Number(data.stageIndex) || 0,
    totalStages: Number(data.totalStages) || 0,
    gitHead: String(data.gitHead || ""),
    verifyStatus: String(data.verifyStatus || ""),
    summary: redact(String(data.summary || "")).slice(0, 500),
    updatedAt: new Date().toISOString(),
  };
  writeAtomic(file, JSON.stringify(payload, null, 2), 0o600);
  return payload;
}

export function loadStageCheckpoint(cwd) {
  const file = path.join(cwd, CHECKPOINT_REL);
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    return null;
  }
}

export function clearStageCheckpoint(cwd) {
  const file = path.join(cwd, CHECKPOINT_REL);
  try {
    fs.unlinkSync(file);
  } catch {}
}

export function shouldFanOut(tasks = [], { maxConcurrency = 3 } = {}) {
  if (!Array.isArray(tasks) || tasks.length < 2) return false;
  const seen = new Set();
  for (const t of tasks) {
    const files = Array.isArray(t?.targetFiles) ? t.targetFiles.filter(Boolean) : [];
    if (!files.length) return false;
    for (const f of files) {
      if (seen.has(f)) return false;
      seen.add(f);
    }
  }
  return maxConcurrency >= 2;
}

export function buildWorkerPacket({
  task = "",
  targetFiles = [],
  constraints = [],
  record = {},
} = {}) {
  return {
    task: String(task || "").slice(0, 800),
    targetFiles: [...new Set((targetFiles || []).filter(Boolean))].slice(0, 20),
    constraints: (constraints || []).map((c) => String(c).slice(0, 200)).slice(0, 8),
    objective: String(record?.objective || "").slice(0, 200),
    decisions: (record?.decisions || []).slice(-6).map((d) => String(d).slice(0, 140)),
  };
}

export function summarizeWorkerResult({
  status = "done",
  changedFiles = [],
  diff = "",
  verifyExitCode = null,
} = {}) {
  const diffLines = String(diff || "")
    .split(/\r?\n/)
    .filter((l) => (l.startsWith("+") || l.startsWith("-")) && !l.startsWith("+++") && !l.startsWith("---"))
    .slice(0, 10);
  return {
    status,
    changedFiles: [...new Set((changedFiles || []).filter(Boolean))].slice(0, 25),
    diffSummary: diffLines.join("\n"),
    verifyExitCode,
  };
}

export function createFailFastBreaker(maxConsecutive = 2) {
  let lastKey = "";
  let count = 0;
  return {
    recordFailure(key) {
      const k = String(key || "unknown");
      if (k === lastKey) count++;
      else {
        lastKey = k;
        count = 1;
      }
      return { tripped: count >= maxConsecutive, count, key: k };
    },
    reset() {
      lastKey = "";
      count = 0;
    },
  };
}

export function acquireSleepGuard({ platform = process.platform, spawnImpl = spawn } = {}) {
  let child = null;
  try {
    if (platform === "darwin") {
      child = spawnImpl("caffeinate", ["-i"], { stdio: "ignore" });
    } else if (platform === "linux") {
      child = spawnImpl("systemd-inhibit", ["--what=idle", "sleep", "infinity"], { stdio: "ignore" });
    }
    child?.on?.("error", () => {});
    child?.unref?.();
  } catch {
    child = null;
  }
  return () => {
    try {
      child?.kill?.();
    } catch {}
    child = null;
  };
}
