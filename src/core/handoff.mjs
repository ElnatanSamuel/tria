// Compact reference copies only. The user's prompt, attachments, original
// responses and workflow decisions never go through this filter.
export function concise(text) {
  if (typeof text !== "string" || text.length < 800) return text;
  // Match only plain passing TAP records. Keep failures, skips, TODOs
  // and any diagnostic payloads we do not understand.
  return text
    .replace(
      /data:(?:image|video)\/[a-z0-9.+-]+;base64,[A-Za-z0-9+/=]+/gi,
      "[media payload omitted]",
    )
    .replace(
      /^(?:(?:# Subtest: [^\n]*\n)?ok \d+ - [^#\n]*\n(?:  ---\n  duration_ms: [\d.]+\n(?:  type: 'test'\n)?  \.\.\.\n)?){3,}/gm,
      (block) =>
        "[TAP: " +
        block.match(/^ok \d+ - /gm).length +
        " passing tests omitted]\n",
    )
    .replace(
      /^([^\n]{2,300})\n(?:\1\n){3,}/gm,
      (block, line) =>
        line + " [×" + Math.round(block.length / (line.length + 1)) + "]\n",
    );
}

function excerpt(text, limit, terms) {
  if (text.length <= limit) return text;
  const size = Math.floor(limit / 4);
  const middle = text.slice(size, -size);
  const hits = [];
  let remaining = size * 2;
  const lines = middle.split("\n");
  for (const critical of [true, false]) {
    let contextAfter = 0;
    for (const line of lines) {
      if (remaining <= 0) break;
      const important =
        /error|fail|exception|warning|blocked|must|never|not ok|TODO/i.test(
          line,
        );
      if (critical) {
        if (!important && contextAfter <= 0) continue;
        contextAfter = important ? 2 : contextAfter - 1;
      } else {
        if (important) continue;
        if (
          !line
            .toLowerCase()
            .split(/[^a-z0-9_-]+/)
            .some((t) => terms.has(t))
        )
          continue;
      }
      hits.push(line.slice(0, remaining));
      remaining -= line.length + 1;
    }
  }
  return [text.slice(0, size), hits.join("\n"), text.slice(-size)].join(
    "\n…\n",
  );
}

export function handoff(items, request, limit, workflow = false) {
  if (!items.length) return "";
  const terms = new Set(
    request
      .toLowerCase()
      .match(/[a-z0-9_-]{4,}/g)
      ?.slice(0, 80),
  );
  const seen = new Map();
  const rows = items.map((item, index) => {
    const label = workflow ? item.step : item[0];
    const raw = workflow ? item.output : item[1];
    const previous = seen.get(raw);
    const value =
      previous !== undefined && raw?.length > 60
        ? "[Same output as entry " + (previous + 1) + "]"
        : concise(raw);
    if (previous === undefined) seen.set(raw, index);
    return [label || "", value || ""];
  });
  const encode = (list) =>
    JSON.stringify(
      workflow ? list.map(([step, output]) => ({ step, output })) : list,
    );
  const full = encode(rows);
  if (full.length <= limit) return full;
  // Share the budget between stages so a long final log cannot erase
  // earlier findings. Keep each serialized result valid JSON.
  let allowance = limit - 32;
  const selected = [];
  for (let i = rows.length - 1; i >= 0; i--) {
    const [label, value] = rows[i];
    let cap = Math.floor(allowance / (i + 1));
    let row;
    do {
      const title = excerpt(label, Math.max(32, Math.floor(cap / 3)), terms);
      row = [
        title,
        excerpt(value, Math.max(40, cap - title.length - 42), terms),
      ];
      if (encode([row]).length <= allowance / (i + 1)) break;
      cap = Math.floor(cap * 0.7);
    } while (cap > 70);
    allowance -= encode([row]).length;
    selected.unshift(row);
  }
  let encoded = encode(selected);
  while (encoded.length > limit && selected.length > 1) {
    selected.shift();
    encoded = encode(selected);
  }
  return encoded;
}
