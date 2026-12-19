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
