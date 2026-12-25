import { redact } from "../core/tools.mjs";
import { validateBaseUrl } from "./registry.mjs";
import { parseRateLimitHeaders } from "../core/provider-usage.mjs";

function authHeaders(apiKey) {
  return apiKey ? { Authorization: `Bearer ${apiKey}` } : {};
}

function classifyStatus(status) {
  if (status === 401 || status === 403) return "auth";
  if (status === 402 || status === 429) return "billing";
  if (status === 404) return "routing";
  return "routing";
}

export async function listRemoteModels({
  baseUrl,
  apiKey = "",
  fetchImpl = fetch,
  signal,
}) {
  const safeBase = validateBaseUrl(baseUrl, { requireAuth: Boolean(apiKey) });
  const reqSignal = signal
    ? AbortSignal.any([signal, AbortSignal.timeout(30000)])
    : AbortSignal.timeout(30000);
  const res = await fetchImpl(`${safeBase}/models`, {
    method: "GET",
    headers: authHeaders(apiKey),
    redirect: "error",
    signal: reqSignal,
  });
  if (!res.ok) {
    const err = Error(`Model listing failed (HTTP ${res.status}).`);
    err.kind = classifyStatus(res.status);
    throw err;
  }
  const body = await res.json().catch(() => null);
  if (!body || !Array.isArray(body.data)) {
    const err = Error("Unexpected /models response format.");
    err.kind = "format";
    throw err;
  }
  return body.data
    .map((m) => (typeof m?.id === "string" ? m.id : ""))
    .filter(Boolean);
}

export async function streamChatCompletion({
  baseUrl,
  apiKey = "",
  model,
  messages,
  onDelta,
  fetchImpl = fetch,
  signal,
}) {
  const safeBase = validateBaseUrl(baseUrl, { requireAuth: Boolean(apiKey) });
  if (!model || !Array.isArray(messages) || !messages.length)
    throw Error("Model and messages are required.");
  const reqSignal = signal
    ? AbortSignal.any([signal, AbortSignal.timeout(120000)])
    : AbortSignal.timeout(120000);
  const res = await fetchImpl(`${safeBase}/chat/completions`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...authHeaders(apiKey),
    },
    body: JSON.stringify({
      model,
      messages,
      stream: true,
      stream_options: { include_usage: true },
    }),
    redirect: "error",
    signal: reqSignal,
  });
  const rateLimits = parseRateLimitHeaders(res.headers);
  if (!res.ok) {
    const raw = await res.text().catch(() => "");
    const err = Error(redact(raw || `HTTP ${res.status}`).slice(0, 300));
    err.kind = classifyStatus(res.status);
    err.status = res.status;
    err.rateLimits = rateLimits;
    throw err;
  }
  const contentType = res.headers?.get?.("content-type") || "";
  if (!contentType.includes("text/event-stream")) {
    const data = await res.json().catch(() => null);
    const text = data?.choices?.[0]?.message?.content;
    if (typeof text !== "string") {
      const err = Error("Unexpected chat completion response format.");
      err.kind = "format";
      throw err;
    }
    onDelta?.(text);
    return { text, usage: data.usage || {}, rateLimits };
  }
  let text = "";
  let usage = {};
  let buffer = "";
  const decoder = new TextDecoder();
  for await (const chunk of res.body) {
    buffer += decoder.decode(chunk, { stream: true });
    const lines = buffer.split(/\r?\n/);
    buffer = lines.pop() || "";
    for (const line of lines) {
      if (!line.startsWith("data:")) continue;
      const payload = line.slice(5).trim();
      if (!payload || payload === "[DONE]") continue;
      let event;
      try {
        event = JSON.parse(payload);
      } catch {
        continue;
      }
      const delta = event?.choices?.[0]?.delta?.content;
      if (typeof delta === "string" && delta) {
        text += delta;
        onDelta?.(delta);
      }
      if (event?.usage) usage = event.usage;
    }
  }
  return { text, usage, rateLimits };
}
