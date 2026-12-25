export function diffCounts(lines) {
  if (!Array.isArray(lines) || !lines.length) return null;
  let added = 0;
  let removed = 0;
  for (const line of lines) {
    if (typeof line !== "string") continue;
    if (line.startsWith("+") && !line.startsWith("+++")) added++;
    else if (line.startsWith("-") && !line.startsWith("---")) removed++;
  }
  return added || removed ? { added, removed } : null;
}

const READ_TITLES = new Set(["Reading file", "Searching", "Listing directory"]);
const EDIT_TITLES = new Set(["Editing file", "File changed", "File removed"]);

/**
 * Collapses consecutive read/search/thinking steps into clean summary rows
 * while preserving every underlying item for click/Ctrl+T expansion.
 */
export function groupActivitySteps(steps = []) {
  const groups = [];
  for (const step of steps) {
    if (!step?.title) continue;
    const prev = groups.at(-1);
    if (READ_TITLES.has(step.title)) {
      if (prev && prev.kind === "read") {
        prev.items.push(step);
        continue;
      }
      groups.push({ kind: "read", items: [step] });
      continue;
    }
    if (step.title === "Thinking") {
      if (prev && prev.kind === "think") {
        prev.items.push(step);
        continue;
      }
      groups.push({ kind: "think", items: [step] });
      continue;
    }
    if (EDIT_TITLES.has(step.title)) {
      groups.push({
        kind: "edit",
        items: [step],
        counts: diffCounts(step.lines),
      });
      continue;
    }
    if (step.title === "Running command") {
      groups.push({ kind: "run", items: [step] });
      continue;
    }
    groups.push({ kind: "other", items: [step] });
  }
  return groups;
}
