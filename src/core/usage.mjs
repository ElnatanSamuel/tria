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
      if (!at || at < week) continue;
      const {input,output,total}=tokens(u);

      const count =
        Number.isFinite(input) || Number.isFinite(output)
          ? (Number.isFinite(input) ? input : 0) +
            (Number.isFinite(output) ? output : 0)
          : (total ?? NaN);
      if (!Number.isFinite(count)) {
        missing++;
        continue;
      }
      if (at >= start) today += count;
      seven += count;
    }
  return { today, seven, missing };
}
// Desktop usage is derived entirely from local turn records.
export function providerUsage(sessions, installed, now = new Date()) {
  const since=new Date(now);
  since.setHours(0,0,0,0);
  since.setDate(since.getDate()-6);
  const groups=new Map(installed.map(a=>[a,[]]));
  for(const session of sessions) for(const turn of session.turns || []){
    if(!turn.at || turn.at<since) continue;
    const a=turn.a || "Unknown";
    if(!groups.has(a)) groups.set(a,[]);
    groups.get(a).push(turn);
  }
  return [...groups].map(([a,turns])=>({
    a, count:turns.length,...totals(turns),...usageSummary([{turns}],now)
  })).sort((a,b)=>b.seven-a.seven);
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

const percent = value => Math.round(Math.max(0, Math.min(100, value)) * 10) / 10;
function remaining(pct, width) {
  return formatBar(pct, width) + " " + percent(pct) + "% left";
}
function windowLabel(value) {
  if (typeof value === "number" && value > 0) {
    if (value === 1440) return "Daily";
    if (value === 10080) return "Weekly";
    return value % 60 ? value + " min" : value / 60 + "h";
  }
  const label = String(value || "Window").replace(/ limit remaining/i, "").replaceAll("_", " ");
  return label.charAt(0).toUpperCase() + label.slice(1);
}
function resetLabel(value) {
  if (!value) return "";
  const date = new Date(typeof value === "number" ? value * 1000 : value);
  if (!Number.isFinite(date.getTime())) return "";
  return " · resets " + date.toLocaleString("en", {
    month: "short", day: "numeric", hour: "2-digit", minute: "2-digit", hour12: false,
  });
}

export function quotaGroups(provider, data) {
  const groups = provider === "agy"
    ? data?.command?.data?.groups || []
    : Object.values(data?.rateLimitsByLimitId || {});
  if (provider === "codex" && !groups.length && data?.rateLimits) groups.push(data.rateLimits);
  const lines = [];

  for (const group of groups) {
    const rows = [];
    const windows = provider === "agy" ? group.buckets || [] : [group.primary, group.secondary];
    for (const w of windows) {
      if (!w) continue;
      const agy = provider === "agy";
      const value = agy ? w.remaining_fraction : w.usedPercent;
      if (!Number.isFinite(value) || value < 0 || value > (agy ? 1 : 100)) continue;
      const pct = agy ? value * 100 : 100 - value;
      const label = windowLabel(agy ? w.window || w.name : w.windowDurationMins);
      rows.push({label,pct:percent(pct),reset:resetLabel(agy ? w.reset_time : w.resetsAt)});
    }
    if (rows.length)
      lines.push({name:group.name || group.limitName || group.limitId || (provider === "agy" ? "Antigravity" : "Codex"),rows});
  }
  return lines;
}
export function quotaReport(provider,data,width=88){
  const lines=[];
  const barWidth = Math.max(6, Math.min(22, width - 52));
  for (const group of quotaGroups(provider,data)){
    lines.push(group.name,...group.rows.map(({label,pct,reset})=>label.padEnd(9)+remaining(pct,barWidth)+reset));
  }
  return lines.join("\n") || "No remaining quota reported by this provider.";
}

function capacity(label, used, limit, width) {
  if (!Number.isFinite(used) || !Number.isFinite(limit) || limit <= 0)
    return label + "   " + fmt(used) + " used / " + fmt(limit) + " limit";
  const left = Math.max(0, limit - used);
  return label.padEnd(9) + remaining(100 * left / limit, width) +
    " · " + fmt(left) + " of " + fmt(limit) + " left" +
    (used > limit ? " · " + fmt(used - limit) + " over" : "");
}

const valid = (...values) =>
  values.find((n) => Number.isSafeInteger(n) && n >= 0);
export function tokens(u = {}) {
  u ??= {};
  return {
    input: valid(u.input_tokens, u.input, u.inputTokens),
    output: valid(u.output_tokens, u.output, u.outputTokens),
    cache: valid(
      u.cached_input_tokens,
      u.cache_read_input_tokens,
      u.cache_read_tokens,
      u.cachedReadTokens,
      u.cachedInputTokens,
      u.cached,
    ),
    total: valid(u.total_tokens, u.total, u.totalTokens),
  };
}
export function totals(turns) {
  const sum = {};
  for (const t of turns)
    for (const [k, n] of Object.entries(tokens(t.usage))) {
      if (n !== undefined) sum[k] = (sum[k] || 0) + n;
    }
  return sum;
}
const fmt = (n) => (n === undefined ? "—" : n.toLocaleString("en"));
const short = new Intl.NumberFormat("en", {
  notation: "compact",
  maximumFractionDigits: 1,
});
export function tokenLine(stats, compact = false) {
  const f = (n) => (compact && n !== undefined ? short.format(n) : fmt(n));
  return (
    "In " +
    f(stats.input) +
    " · Out " +
    f(stats.output) +
    " · Cache " +
    f(stats.cache)
  );
}
export function promptSavings(turns) {
  let count = 0, baseline = 0, sent = 0;
  for (const {promptSize: p} of turns) {
    if (!(p?.baseline > 0) || ![p.baseline, p.request, p.added].every(Number.isSafeInteger)) continue;
    count++;
    baseline += p.baseline;
    sent += p.request + p.added;
  }
  const saved = baseline - sent;
  return { count, baseline, sent, saved, percent: baseline ? Math.round(1000 * saved / baseline) / 10 : 0 };
}

export function usageReport(session, sessions, budget, lean, width = 88) {
  const barWidth = Math.max(6, Math.min(22, width - 52));
  const turns = session.turns;
  const last = turns.at(-1);
  const row = (t) => {
    const v = tokens(t.usage),
      p = t.promptSize;
    return [
      t.a + " · " + (t.workflowStep || t.role),
      tokenLine(v) + " · Provider total " + fmt(v.total),
      p
        ? "Prompt " +
          fmt(p.request) +
          " B task + " +
          fmt(p.added) +
          " B Tria" +
          (p.manual ? " (includes " + fmt(p.manual) + " B Manual)" : "")
        : "Prompt size unavailable",
      t.a === "agy"
        ? "Agy defaults · " +
          (t.leanAgy === true
            ? "disabled"
            : t.leanAgy === false
              ? "enabled"
              : "unknown")
        : "",
    ]
      .filter(Boolean)
      .join("\n");
  };
  const scope = (list) => {
    const sum = totals(list);
    return tokenLine(sum) + " · Provider totals " + fmt(sum.total);
  };

  const used = spent(turns);
  const savings = promptSavings(turns);
  return [
    "Session · " + turns.length + " completed requests",
    scope(turns),
    ...(savings.count ? [
      "Prompt reduction " + formatBar(savings.percent, barWidth) + " " + savings.percent + "%",
      fmt(savings.baseline) + " B baseline → " + fmt(savings.sent) + " B sent · " + fmt(savings.saved) + " B saved",
      savings.count + " requests compared with repeated rules, notes and standard handoffs.",
      "Prompt bytes only. Provider billing and internal tool calls vary.",
    ] : []),
    budget
      ? capacity("Budget", used, budget, barWidth) + " · input + output"
      : "Budget   Off · /budget 100000",
    last?.usage?.context_limit || last?.usage?.context_used != null
      ? capacity("Context", last.usage.context_used, last.usage.context_limit, barWidth)
      : "Context  Window unreported",
    "",
    "Project · all saved chats",
    scope(sessions.flatMap((s) => s.turns)),
    usageLine(sessions) + " (provider totals, falling back to input + output)",
    "",
    "— = unreported. Sums include only reported fields. Cache may overlap input.",
    "Provider totals can differ from input + output. These are not billing figures.",
    "Prompt sizes use UTF-8 bytes, excluding media and provider-internal context.",
    "Agy defaults · " +
      (lean ? "disabled" : "enabled") +
      " · /agy-context · /usage limits",
    ...turns
      .slice()
      .reverse()
      .map((t, i) => "\n#" + (turns.length - i) + " · " + row(t)),
  ].join("\n");
}
export function spent(turns) {
  return turns.reduce((s, t) => {
    const v = tokens(t.usage);
    if (v.input === undefined && v.output === undefined) return s + (v.total ?? 0);
    return s + (v.input ?? 0) + (v.output ?? 0);
  }, 0);
}
export async function checkBudget(turns, budget, ask) {
  if (!budget || spent(turns) < budget * 0.8) return true;
  const used = spent(turns);
  return (
    (await ask({
      title: "Session budget · " + fmt(used) + " / " + fmt(budget) + " tokens",
      details:
        "Based on reported input + output. One request or parallel batch may exceed this warning threshold.",
      items: ["Stop", "Continue once"],
    })) === 1
  );
}
export function promptSize(task, text, manual = "") {
  const request = Buffer.byteLength(task);
  return {
    request,
    added: Buffer.byteLength(text) - request,
    manual: Buffer.byteLength(manual),
  };
}
