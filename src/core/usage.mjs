// Local calendar days, independent of the provider's reset windows.
export function usageSummary(sessions, now = new Date()) {
  const start = new Date(now);
  start.setHours(0, 0, 0, 0);
  const week = new Date(start);
  week.setDate(start.getDate() - 6);
  let today = 0,
    seven = 0,
    missing = 0;
  for (const session of sessions)
    for (const { at, usage: u } of session.turns) {
      if (!at || at < week || at > now) continue;
      const input = u?.input_tokens ?? u?.input;
      const output = u?.output_tokens ?? u?.output;
      const count =
        u?.total_tokens ??
        u?.total ??
        (Number.isFinite(input) || Number.isFinite(output)
          ? (Number.isFinite(input) ? input : 0) +
            (Number.isFinite(output) ? output : 0)
          : NaN);
      if (!Number.isFinite(count)) {
        missing++;
        continue;
      }
      if (at >= start) today += count;
      seven += count;
    }
  return { today, seven, missing };
}
export function usageLine(sessions, width = 80) {
  const { today, seven, missing } = usageSummary(sessions);
  if (width < 62) {
    const fmt = new Intl.NumberFormat("en", {
      notation: "compact",
      maximumFractionDigits: 1,
    });
    return (
      "Tokens · Today " +
      fmt.format(today) +
      " · 7d " +
      fmt.format(seven) +
      (missing ? " *" : "")
    );
  }
  return (
    "Project tokens   Today " +
    today.toLocaleString() +
    "   ·   7 days " +
    seven.toLocaleString() +
    (missing ? "   ·   " + missing + " unreported" : "")
  );
}

export function formatBar(pct, width = 20) {
  const clamped = Math.max(0, Math.min(100, Number(pct) || 0));
  const filled = Math.round((clamped / 100) * width);
  return "[" + "█".repeat(filled) + "░".repeat(width - filled) + "]";
}

export function formatLimits(raw) {
  const text = String(raw || "")
    .replace(/\\u0009|\t/g, "\t")
    .trim();
  if (!text) return "No limits reported.";
  const out = [];
  for (const rawLine of text.split("\n")) {
    const line = rawLine.trim();
    if (!line) continue;
    const cols = line.split("\t").map((c) => c.trim()).filter(Boolean);
    if (cols.length >= 3 && /\d+%/.test(cols[2])) {
      const pct = Number(cols[2].replace("%", ""));
      const label = (cols[0] + " · " + cols[1].replace(/ Limit Remaining/i, ""))
        .slice(0, 28)
        .padEnd(28);
      const reset = cols[3]
        ? " · resets " + cols[3].replace("T", " ").replace(/:\d{2}Z$/, "Z")
        : "";
      out.push(`${label} ${formatBar(pct)} ${String(pct).padStart(3)}% left${reset}`);
      continue;
    }
    const usedMatch = line.match(/(\d+(?:\.\d+)?)%\s*used/i);
    if (usedMatch) {
      const pct = Number(usedMatch[1]);
      out.push(`${formatBar(pct)}  ${line}`);
      continue;
    }
    out.push(line);
  }
  return out.join("\n");
}
