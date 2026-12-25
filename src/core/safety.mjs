export const SECRET_PATTERNS = [
  { label: "OpenAI / OpenRouter key", re: /\bsk-(?:or-v1-|proj-)?[A-Za-z0-9_-]{20,}\b/g },
  { label: "Anthropic key", re: /\bsk-ant-[A-Za-z0-9_-]{20,}\b/g },
  { label: "Stripe live key", re: /\b(?:sk|pk)_live_[A-Za-z0-9]{16,}\b/g },
  { label: "GitHub token", re: /\b(?:ghp_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,})\b/g },
  { label: "AWS access key", re: /\bAKIA[0-9A-Z]{16}\b/g },
  { label: "Google API key", re: /\bAIza[0-9A-Za-z_-]{30,}\b/g },
  { label: "Slack token", re: /\bxox[baprs]-[0-9A-Za-z-]{10,}\b/g },
  { label: "Private key block", re: /-----BEGIN [A-Z ]*PRIVATE KEY-----/g },
  {
    label: "Hardcoded secret assignment",
    re: /\b(?:api[_-]?key|secret|password|token)\s*[:=]\s*["'][A-Za-z0-9/+_=.-]{16,}["']/gi,
  },
];

function mask(val) {
  const s = String(val || "");
  if (s.length <= 10) return "***";
  return `${s.slice(0, 6)}…${s.slice(-3)}`;
}

export function scanDiffSecrets(diff = "", filePath = "") {
  const findings = [];
  const seen = new Set();
  const base = String(filePath || "").split(/[\\/]/).pop() || "";
  if (/^\.env(\..+)?$/i.test(base) && !/\.example$|\.sample$|\.template$/i.test(base)) {
    findings.push({ label: ".env file modified", preview: base });
  }
  const added = String(diff || "")
    .split(/\r?\n/)
    .filter((line) => line.startsWith("+") && !line.startsWith("+++"));
  for (const line of added) {
    const text = line.slice(1);
    for (const { label, re } of SECRET_PATTERNS) {
      re.lastIndex = 0;
      let m;
      while ((m = re.exec(text)) !== null) {
        const preview = mask(m[0]);
        const key = `${label}:${preview}`;
        if (seen.has(key)) continue;
        seen.add(key);
        findings.push({ label, preview });
      }
    }
  }
  return findings;
}

export function isNotebookPath(filePath = "") {
  return String(filePath || "").toLowerCase().endsWith(".ipynb");
}

export function notebookToText(raw) {
  let nb;
  try {
    nb = typeof raw === "string" ? JSON.parse(raw) : raw;
  } catch {
    return null;
  }
  if (!nb || !Array.isArray(nb.cells)) return null;
  const parts = [];
  nb.cells.forEach((cell, i) => {
    const type = cell?.cell_type || "cell";
    const src = Array.isArray(cell?.source)
      ? cell.source.join("")
      : typeof cell?.source === "string"
        ? cell.source
        : "";
    parts.push(`# %% [${i + 1}:${type}]`);
    parts.push(src.replace(/\r\n/g, "\n").replace(/\n$/, ""));
  });
  return parts.join("\n");
}

export function diffNotebookText(beforeRaw, afterRaw) {
  const before = beforeRaw != null ? notebookToText(beforeRaw) : "";
  const after = afterRaw != null ? notebookToText(afterRaw) : "";
  if (before === null || after === null) return "";
  const a = before ? before.split("\n") : [];
  const b = after ? after.split("\n") : [];
  const out = [];
  const max = Math.max(a.length, b.length);
  for (let i = 0; i < max; i++) {
    if (a[i] === b[i]) {
      if (out.length && out[out.length - 1] !== "...") out.push(` ${a[i]}`);
      continue;
    }
    if (a[i] !== undefined) out.push(`-${a[i]}`);
    if (b[i] !== undefined) out.push(`+${b[i]}`);
  }
  if (!out.length) return "Notebook cells unchanged (outputs/metadata ignored).";
  return ["--- cells (before)", "+++ cells (after)", ...out.slice(0, 200)].join("\n");
}

export function assessBlastRadius(files = []) {
  const count = files.length;
  let added = 0;
  let removed = 0;
  for (const f of files) {
    added += Number(f?.added) || 0;
    removed += Number(f?.removed) || 0;
  }
  const reasons = [];
  if (count > 10) reasons.push(`${count} files touched`);
  if (removed > 300) reasons.push(`${removed} lines deleted`);
  if (added + removed > 600) reasons.push(`${added + removed} total lines changed`);
  return { large: reasons.length > 0, count, added, removed, reasons };
}
