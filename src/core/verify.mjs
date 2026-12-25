import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { execFileSync, spawn } from "node:child_process";

const MAX_TAIL = 4000;

function readJson(file) {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    return null;
  }
}

function gitHead(cwd) {
  try {
    return execFileSync("git", ["rev-parse", "--short", "HEAD"], {
      cwd,
      encoding: "utf8",
      timeout: 1500,
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
  } catch {
    return "";
  }
}

export function detectChecks(cwd = process.cwd()) {
  const checks = [];
  const pkg = readJson(path.join(cwd, "package.json"));
  const scripts = pkg?.scripts || {};
  const pm = fs.existsSync(path.join(cwd, "pnpm-lock.yaml"))
    ? "pnpm"
    : fs.existsSync(path.join(cwd, "yarn.lock"))
      ? "yarn"
      : fs.existsSync(path.join(cwd, "bun.lockb")) || fs.existsSync(path.join(cwd, "bun.lock"))
        ? "bun"
        : "npm";
  for (const name of ["test", "typecheck", "lint", "build"]) {
    if (typeof scripts[name] === "string" && scripts[name].trim()) {
      checks.push({
        id: name,
        label: name[0].toUpperCase() + name.slice(1),
        command: name === "test" && pm === "npm" ? "npm test" : `${pm} run ${name}`,
      });
    }
  }
  if (!checks.length && fs.existsSync(path.join(cwd, "Cargo.toml"))) {
    checks.push({ id: "test", label: "Test", command: "cargo test" });
    checks.push({ id: "check", label: "Check", command: "cargo check" });
  }
  if (!checks.length && fs.existsSync(path.join(cwd, "go.mod"))) {
    checks.push({ id: "test", label: "Test", command: "go test ./..." });
  }
  if (
    !checks.length &&
    (fs.existsSync(path.join(cwd, "pyproject.toml")) ||
      fs.existsSync(path.join(cwd, "pytest.ini")))
  ) {
    checks.push({ id: "test", label: "Test", command: "pytest" });
  }
  return checks;
}

export function runCheck(command, { cwd = process.cwd(), signal, timeoutMs = 120000 } = {}) {
  const startedAt = Date.now();
  const rev = gitHead(cwd);
  return new Promise((resolve) => {
    let tail = "";
    let settled = false;
    const append = (chunk) => {
      tail = (tail + chunk.toString("utf8")).slice(-MAX_TAIL);
    };
    const finish = (status, exitCode) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      signal?.removeEventListener("abort", onAbort);
      resolve({
        command,
        status,
        exitCode,
        durationMs: Date.now() - startedAt,
        gitHead: rev,
        outputTail: tail.trim(),
        at: Date.now(),
      });
    };
    const child = spawn(command, {
      cwd,
      shell: true,
      detached: process.platform !== "win32",
      stdio: ["ignore", "pipe", "pipe"],
    });
    const killTree = () => {
      try {
        if (process.platform === "win32" && child.pid) {
          execFileSync("taskkill", ["/PID", String(child.pid), "/T", "/F"], {
            stdio: "ignore",
            timeout: 3000,
          });
        } else if (process.platform !== "win32" && child.pid) {
          process.kill(-child.pid, "SIGTERM");
        } else {
          child.kill("SIGTERM");
        }
      } catch {}
    };
    const onAbort = () => {
      killTree();
      finish("cancelled", null);
    };
    const timer = setTimeout(() => {
      killTree();
      finish("cancelled", null);
    }, timeoutMs);
    signal?.addEventListener("abort", onAbort, { once: true });
    child.stdout?.on("data", append);
    child.stderr?.on("data", append);
    child.on("error", (err) => {
      append(err.message);
      finish("failed", 1);
    });
    child.on("close", (code) => {
      if (code === 0) finish("passed", 0);
      else finish("failed", typeof code === "number" ? code : 1);
    });
  });
}

export function checkStatus(result, editedAfter = false) {
  if (!result) return "unconfigured";
  if (editedAfter && result.status === "passed") return "stale";
  return result.status;
}

export function summarizeVerifyFailure(output = "") {
  const text = String(output || "");
  if (!text.trim()) return "Command exited with a non-zero status.";
  const env = text.match(/(?:missing|undefined|unset|required)[^.\n]{0,40}\b([A-Z][A-Z0-9_]{2,})\b/i);
  if (env) return `Missing environment variable or config: ${env[1]}.`;
  const mod = text.match(/Cannot find (?:module|package) ['"]([^'"]+)['"]|ModuleNotFoundError: No module named ['"]([^'"]+)['"]/i);
  if (mod) return `Missing dependency: ${mod[1] || mod[2]}.`;
  if (/EADDRINUSE|address already in use/i.test(text))
    return "A port is already in use by another process.";
  if (/SyntaxError|Unexpected token/i.test(text))
    return "Syntax error — check the edited file for typos or mismatched brackets.";
  if (/error TS\d+|TypeError:|is not assignable to type/i.test(text))
    return "Type error — a value doesn't match the expected type.";
  if (/AssertionError|ERR_ASSERTION|FAIL\b|Expected.*Received/i.test(text))
    return "One or more tests failed an assertion.";
  if (/EACCES|Permission denied|operation not permitted/i.test(text))
    return "Permission denied while running the check.";
  if (/ETIMEDOUT|ECONNREFUSED|ENOTFOUND/i.test(text))
    return "Network or local service connection failed.";
  return "Check failed — expand output to inspect the error.";
}

export function reproducibilityHeader({ cwd = process.cwd(), env = process.env } = {}) {
  const rows = [`- **Node:** \`${process.version}\``];
  const lockfiles = ["package-lock.json", "pnpm-lock.yaml", "yarn.lock", "uv.lock", "poetry.lock", "Cargo.lock"];
  for (const name of lockfiles) {
    const full = path.join(cwd, name);
    if (!fs.existsSync(full)) continue;
    try {
      const hash = crypto.createHash("sha256").update(fs.readFileSync(full)).digest("hex").slice(0, 12);
      rows.push(`- **Lockfile:** \`${name}\` (\`${hash}\`)`);
      break;
    } catch {}
  }
  const seeds = ["PYTHONHASHSEED", "SEED", "RANDOM_SEED"]
    .filter((k) => env[k])
    .map((k) => `${k}=${env[k]}`);
  if (seeds.length) rows.push(`- **Seeds:** \`${seeds.join(", ")}\``);
  return rows;
}

export function formatVerify(results = []) {
  if (!results.length) return "No verification checks recorded.";
  const icon = {
    passed: "✓",
    failed: "✗",
    cancelled: "○",
    stale: "!",
    unconfigured: "○",
  };
  return results
    .map((r) => {
      const st = r.effectiveStatus || r.status;
      const secs = r.durationMs ? ` (${(r.durationMs / 1000).toFixed(1)}s)` : "";
      const hint = st === "failed" ? `\n  → ${summarizeVerifyFailure(r.outputTail || r.output || r.tail || "")}` : "";
      return `${icon[st] || "○"} ${r.command} · ${st}${secs}${hint}`;
    })
    .join("\n");
}

export function exportEvidence({ files = [], verify = [], objective = "", cwd = process.cwd() } = {}) {
  const lines = ["# Verification Evidence"];
  if (objective) lines.push("", `**Goal:** ${objective}`);
  lines.push("", "## Environment", ...reproducibilityHeader({ cwd }));
  lines.push("", "## Checks");
  if (!verify.length) {
    lines.push("- No verification checks recorded.");
  } else {
    for (const r of verify) {
      const st = r.effectiveStatus || r.status;
      const rev = r.gitHead ? ` @ \`${r.gitHead}\`` : "";
      const exit = r.exitCode === null || r.exitCode === undefined ? "" : ` (exit ${r.exitCode})`;
      lines.push(`- **${st}** \`${r.command}\`${exit}${rev}`);
    }
  }
  lines.push("", "## Changed files");
  if (!files.length) lines.push("- None recorded.");
  else for (const f of files) lines.push(`- \`${typeof f === "string" ? f : f.path}\``);
  return lines.join("\n") + "\n";
}
