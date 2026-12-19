const pushUnique = (list, items, limit = 25) => {
  const out = [...(list || [])];
  for (const item of items) {
    const clean = String(item || "").trim();
    if (!clean || out.includes(clean)) continue;
    out.push(clean);
  }
  return out.slice(-limit);
};

export function emptyRecord() {
  return {
    objective: "",
    decisions: [],
    filesInspected: [],
    filesChanged: [],
    completed: [],
    remaining: [],
    failed: [],
    tests: [],
  };
}

export function updateRecord(existing, turn) {
  const rec = { ...emptyRecord(), ...(existing || {}) };
  if (!rec.objective && turn.q) rec.objective = String(turn.q).slice(0, 200);
  if (turn.role === "improve") return rec;

  const steps = Array.isArray(turn.steps) ? turn.steps : [];
  const inspected = [];
  const changed = [];
  const tests = [];
  for (const st of steps) {
    const title = String(st?.title || "");
    const detail = String(st?.detail || "").trim();
    if (!detail) continue;
    if (/^(Reading|Searching|Listing)/i.test(title) && turn.role === "chat")
      inspected.push(detail);
    else if (/^(File changed|Editing)/i.test(title)) changed.push(detail);
    else if (
      /^Running/i.test(title) &&
      /\b(test|jest|vitest|pytest|node --test|cargo test|go test|npm test)\b/i.test(
        detail,
      )
    )
      tests.push(detail.slice(0, 100));
  }
  rec.filesInspected = pushUnique(rec.filesInspected, inspected, 25);
  rec.filesChanged = pushUnique(rec.filesChanged, changed, 25);
  rec.tests = pushUnique(rec.tests, tests, 10);

  const lines = String(turn.text || "")
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);
  const firstLine = (lines[0] || "").slice(0, 140);
  if (firstLine) {
    const label = (turn.workflowStep || turn.role || "turn") + ": " + firstLine;
    rec.completed = pushUnique(rec.completed, [label], 12);
  }
  if (["plan", "review", "chat"].includes(turn.role)) {
    const picked = lines
      .filter((l) => /^(?:[-*] |Decision:|Fix:|Plan:)/i.test(l))
      .map((l) => l.replace(/^[-*]\s+/, "").slice(0, 140))
      .slice(0, 4);
    rec.decisions = pushUnique(rec.decisions, picked, 12);
  }
  if (turn.role === "plan") {
    const todo = lines
      .filter((l) => /^\d+[.)]\s+/.test(l))
      .map((l) => l.slice(0, 120))
      .slice(0, 6);
    if (todo.length) rec.remaining = todo;
  } else if (turn.role === "code" && rec.remaining.length) {
    rec.remaining = [];
  }
  return rec;
}

export function formatRecord(record, notes = "") {
  if (!record) return "";
  const r = { ...emptyRecord(), ...record };
  const parts = [];
  if (r.objective) parts.push("Objective: " + r.objective);
  if (notes) parts.push("Constraints: " + notes);
  if (r.decisions.length) parts.push("Decisions: " + r.decisions.join(" | "));
  if (r.filesInspected.length)
    parts.push("Files inspected: " + r.filesInspected.join(", "));
  if (r.filesChanged.length)
    parts.push("Files changed: " + r.filesChanged.join(", "));
  if (r.completed.length) parts.push("Completed: " + r.completed.join(" | "));
  if (r.remaining.length) parts.push("Remaining: " + r.remaining.join(" | "));
  if (r.failed.length) parts.push("Failed: " + r.failed.join(" | "));
  if (r.tests.length) parts.push("Tests: " + r.tests.join(" | "));
  return parts.length ? "Project record:\n" + parts.join("\n") : "";
}
