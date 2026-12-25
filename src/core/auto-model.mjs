import { savedEffort } from "../agents/effort.mjs";

const DEEP_RE =
  /\b(?:architect(?:ure)?|security|audit|review|race|deadlock|refactor|migration|schema|database|postgres|sqlite|auth(?:entication)?|oauth|encrypt|deploy|ci\/cd|performance|optimi[sz]e|benchmark|debug|crash|root\s+cause|concurrency|memory\s+leak)\b/i;
const TRACE_RE =
  /(?:TypeError|ReferenceError|SyntaxError|ENOENT|ECONN\w+|Traceback|at\s+\S+:\d+:\d+|exit\s+code\s+[1-9])/i;
const UI_RE =
  /\b(?:ui|ux|css|tailwind|layout|component|screen|page|modal|popover|button|chart|svg|design|frontend|responsive|animation|theme|dark\s+mode|mobile|dashboard|landing)\b/i;
const SIMPLE_RE =
  /^(?:what|why|how|where|when|who|which|explain|show|list|fix\s+typo|rename|update\s+text|format|comment|summarize)\b/i;

function firstInstalled(order, installed, fallback) {
  for (const a of order) {
    if (installed.includes(a)) return a;
  }
  return installed.includes(fallback) ? fallback : installed[0] || fallback;
}

function pickModelForTier(a, tier, db) {
  const pinned = db.choices?.[a] || "";
  if (pinned) return pinned;
  if (a === "claude") {
    return tier === "fast" ? "haiku" : tier === "deep" ? "opus" : "sonnet";
  }
  const recent = Array.isArray(db.recent?.[a]) ? db.recent[a] : [];
  if (!recent.length) return "";
  const pattern =
    tier === "fast"
      ? /\b(?:flash|mini|haiku|fast|lite|nano)\b/i
      : tier === "deep"
        ? /\b(?:opus|pro|o3|o1|max|ultra)\b/i
        : /\b(?:sonnet|flash|pro)\b/i;
  return recent.find((id) => pattern.test(id)) || "";
}

export function pickAutoRoute({
  prompt = "",
  role = "chat",
  hasAudio = false,
  hasImage = false,
  installed = [],
  db = {},
  fallbackAgent = "codex",
  avoidAgent = "",
} = {}) {
  const text = String(prompt || "").trim();
  const eco = Boolean(db.economyMode);
  const words = text.split(/\s+/).filter(Boolean).length;
  const isDeepSignal = DEEP_RE.test(text) || TRACE_RE.test(text) || words >= 60;
  const isUiSignal = hasImage || UI_RE.test(text);
  const isQuickSignal =
    !isDeepSignal && !isUiSignal && (SIMPLE_RE.test(text) || (words > 0 && words < 8));

  if (db.localOnly) {
    const a = installed.includes(fallbackAgent)
      ? fallbackAgent
      : installed[0] || fallbackAgent;
    const isDeep = role === "plan" || role === "review" || isDeepSignal;
    const effort = eco
      ? isDeep
        ? "medium"
        : "low"
      : isDeep
        ? "high"
        : isQuickSignal
          ? "low"
          : "medium";
    return {
      a,
      model: db.choices?.[a] || "",
      effort: effort || savedEffort(db, a, db.choices?.[a] || ""),
      reason: "local-only",
    };
  }

  let order;
  let effort;
  let tier;
  let reason;

  if (hasAudio) {
    order = ["agy", "gemini", fallbackAgent];
    effort = eco ? "low" : "medium";
    tier = "balanced";
    reason = "audio";
  } else if (role === "plan" || role === "review" || isDeepSignal) {
    order = ["codex", "claude", "agy", "gemini", "api"];
    effort = eco ? "medium" : "high";
    tier = eco ? "balanced" : "deep";
    reason =
      role === "plan"
        ? "planning"
        : role === "review"
          ? "review & audit"
          : TRACE_RE.test(text)
            ? "debugging"
            : "complex task";
  } else if (isUiSignal) {
    order = ["agy", "claude", "gemini", "codex", "api"];
    effort = eco ? "low" : words >= 25 ? "high" : "medium";
    tier = "balanced";
    reason = hasImage ? "image input" : "UI & frontend";
  } else if (isQuickSignal) {
    order = ["gemini", "agy", "claude", "codex", "api"];
    effort = "low";
    tier = "fast";
    reason = "quick task";
  } else {
    order = ["codex", "claude", "agy", "gemini", "api"];
    effort = eco ? "low" : "medium";
    tier = "balanced";
    reason = "coding";
  }

  // On review stages, prefer a different installed CLI than the coder for an independent check.
  if (role === "review" && avoidAgent && installed.length > 1) {
    const filtered = order.filter((x) => x !== avoidAgent);
    if (filtered.some((x) => installed.includes(x))) order = filtered;
  }

  const a = firstInstalled(order, installed, fallbackAgent);
  const model = pickModelForTier(a, tier, db);
  return { a, model, effort, reason };
}

export function applyAutoRouting(steps, ctx) {
  let lastCodeAgent = "";
  const routed = steps.map((s) => {
    if (s.role === "improve") return s;
    const stepPrompt = s.custom?.instruction
      ? `${ctx.prompt}\n${s.custom.instruction}`
      : ctx.prompt;
    const pick = pickAutoRoute({
      ...ctx,
      role: s.role,
      prompt: stepPrompt,
      fallbackAgent: s.a || ctx.fallbackAgent,
      avoidAgent: s.role === "review" ? lastCodeAgent : "",
    });
    if (s.role === "code") lastCodeAgent = pick.a;
    return {
      ...s,
      a: pick.a,
      model: pick.model,
      effort: pick.effort,
      _autoReason: pick.reason,
    };
  });
  const summary = routed
    .filter((s) => s.role !== "improve")
    .map(
      (s) =>
        `${s.role}: ${s.a}${s.model ? "/" + s.model : ""}${s.effort ? " (" + s.effort + ")" : ""}`,
    )
    .join(" → ");
  return {
    steps: routed.map(({ _autoReason, ...rest }) => rest),
    summary,
  };
}
