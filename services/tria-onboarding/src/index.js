const ROLES = new Set(["vibecoder", "developer", "researcher", "other"]);
const SETUP_MODES = new Set(["cli", "api"]);
const SOURCES = new Set([
  "",
  "X / Twitter",
  "Reddit",
  "Hacker News",
  "YouTube",
  "Friend",
  "Search",
  "Other",
]);
const THEMES = new Set(["dark", "oled", "slate", "midnight", "forest", "warm"]);

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
};

const MAX_BYTES = 1024;
const RATE_WINDOW_MS = 60_000;
const RATE_MAX = 5;
// Best-effort per-isolate rate limiter (never logs or stores IPs in D1).
const hits = new Map();

function rateLimited(ip) {
  const now = Date.now();
  const entry = hits.get(ip);
  if (!entry || now > entry.resetAt) {
    if (hits.size > 5000) hits.clear();
    hits.set(ip, { count: 1, resetAt: now + RATE_WINDOW_MS });
    return false;
  }
  entry.count++;
  return entry.count > RATE_MAX;
}

async function readBoundedText(req, limit) {
  const len = Number(req.headers.get("content-length") || "");
  if (Number.isFinite(len) && len > limit) return null;
  if (!req.body) {
    const t = await req.text();
    return t.length > limit ? null : t;
  }
  const reader = req.body.getReader();
  const decoder = new TextDecoder();
  let total = 0;
  let out = "";
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > limit) {
      await reader.cancel().catch(() => {});
      return null;
    }
    out += decoder.decode(value, { stream: true });
  }
  return out + decoder.decode();
}

export default {
  async fetch(req, env) {
    if (req.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: cors });
    }
    const url = new URL(req.url);
    if (req.method !== "POST" || url.pathname !== "/onboarding") {
      return new Response("Not found", { status: 404, headers: cors });
    }
    const ip = req.headers.get("cf-connecting-ip") || "unknown";
    if (rateLimited(ip)) {
      return new Response("Too many requests", { status: 429, headers: cors });
    }
    const raw = await readBoundedText(req, MAX_BYTES);
    if (raw === null) {
      return new Response("Payload too large", { status: 413, headers: cors });
    }

    let body;
    try {
      body = JSON.parse(raw);
    } catch {
      return new Response("Invalid JSON", { status: 400, headers: cors });
    }

    const role = ROLES.has(body.role) ? body.role : null;
    if (!role) {
      return new Response("Invalid role", { status: 400, headers: cors });
    }
    const setupMode = SETUP_MODES.has(body.setupMode) ? body.setupMode : null;
    const source = SOURCES.has(body.source || "") ? (body.source || null) : null;
    const theme = THEMES.has(body.theme) ? body.theme : null;
    const accent = /^#[0-9a-f]{6}$/i.test(body.accent || "") ? body.accent : null;
    const appVersion =
      typeof body.appVersion === "string" ? body.appVersion.slice(0, 24) : null;

    await env.DB.prepare(
      "INSERT INTO onboarding (role, setup_mode, source, theme, accent, app_version) VALUES (?, ?, ?, ?, ?, ?)"
    )
      .bind(role, setupMode, source, theme, accent, appVersion)
      .run();

    return new Response(JSON.stringify({ ok: true }), {
      status: 201,
      headers: { ...cors, "Content-Type": "application/json" },
    });
  },
};
