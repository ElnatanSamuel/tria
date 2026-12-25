import net from "node:net";

export function isLoopbackHost(hostname) {
  const clean = String(hostname || "").replace(/^\[|\]$/g, "").toLowerCase();
  if (clean === "localhost" || clean === "::1") return true;
  if (net.isIPv4(clean)) return clean.startsWith("127.");
  if (clean.startsWith("::ffff:")) return clean.slice(7).startsWith("127.");
  return false;
}

export function isLocalEndpoint(raw) {
  try {
    const u = new URL(String(raw || "").trim());
    return isLoopbackHost(u.hostname);
  } catch {
    return false;
  }
}

export function validateBaseUrl(raw, { requireAuth = true, localOnly = false } = {}) {
  let u;
  try {
    u = new URL(String(raw || "").trim());
  } catch {
    throw Error("Invalid base URL.");
  }
  if (u.username || u.password || u.search || u.hash) {
    throw Error("Base URL must not include credentials, query strings, or fragments.");
  }
  const local = isLoopbackHost(u.hostname);
  if (localOnly && !local) {
    throw Error("Local-only privacy mode blocks remote API endpoints.");
  }
  if (u.protocol === "https:") return u.href.replace(/\/+$/, "");
  if (u.protocol === "http:" && (local || !requireAuth)) {
    return u.href.replace(/\/+$/, "");
  }
  throw Error("Remote API endpoints must use https:// to protect your API key.");
}

export const PROVIDER_TEMPLATES = [
  // Native CLI / OAuth subscriptions (official CLIs only — never extract OAuth tokens).
  {
    id: "claude",
    label: "Claude Code",
    adapter: "cli",
    auth: "oauth-cli",
    capabilities: { tools: true, images: true, audio: false, streaming: true, effort: true, planMode: true },
  },
  {
    id: "codex",
    label: "Codex",
    adapter: "cli",
    auth: "oauth-cli",
    capabilities: { tools: true, images: true, audio: false, streaming: true, effort: true, planMode: true },
  },
  {
    id: "agy",
    label: "Antigravity",
    adapter: "cli",
    auth: "oauth-cli",
    capabilities: { tools: true, images: true, audio: true, streaming: true, effort: true, planMode: true },
  },
  {
    id: "gemini",
    label: "Gemini CLI",
    adapter: "cli",
    auth: "oauth-cli",
    capabilities: { tools: true, images: true, audio: true, streaming: true, effort: true, planMode: true },
  },
  // Aggregators & Cloud APIs (user-supplied official API keys).
  {
    id: "openrouter",
    label: "OpenRouter",
    adapter: "openai-compat",
    auth: "api-key",
    baseUrl: "https://openrouter.ai/api/v1",
    keyEnv: "OPENROUTER_API_KEY",
    capabilities: { tools: true, images: true, audio: false, streaming: true, effort: false, planMode: false },
  },
  {
    id: "openai",
    label: "OpenAI API",
    adapter: "openai-compat",
    auth: "api-key",
    baseUrl: "https://api.openai.com/v1",
    keyEnv: "OPENAI_API_KEY",
    capabilities: { tools: true, images: true, audio: false, streaming: true, effort: true, planMode: false },
  },
  {
    id: "anthropic",
    label: "Anthropic API",
    adapter: "anthropic",
    auth: "api-key",
    baseUrl: "https://api.anthropic.com/v1",
    keyEnv: "ANTHROPIC_API_KEY",
    capabilities: { tools: true, images: true, audio: false, streaming: true, effort: true, planMode: false },
  },
  {
    id: "gemini-api",
    label: "Gemini API",
    adapter: "openai-compat",
    auth: "api-key",
    baseUrl: "https://generativelanguage.googleapis.com/v1beta/openai",
    keyEnv: "GEMINI_API_KEY",
    capabilities: { tools: true, images: true, audio: true, streaming: true, effort: false, planMode: false },
  },
  {
    id: "deepseek",
    label: "DeepSeek",
    adapter: "openai-compat",
    auth: "api-key",
    baseUrl: "https://api.deepseek.com/v1",
    keyEnv: "DEEPSEEK_API_KEY",
    capabilities: { tools: true, images: false, audio: false, streaming: true, effort: false, planMode: false },
  },
  {
    id: "groq",
    label: "Groq",
    adapter: "openai-compat",
    auth: "api-key",
    baseUrl: "https://api.groq.com/openai/v1",
    keyEnv: "GROQ_API_KEY",
    capabilities: { tools: true, images: false, audio: false, streaming: true, effort: false, planMode: false },
  },
  {
    id: "mistral",
    label: "Mistral",
    adapter: "openai-compat",
    auth: "api-key",
    baseUrl: "https://api.mistral.ai/v1",
    keyEnv: "MISTRAL_API_KEY",
    capabilities: { tools: true, images: false, audio: false, streaming: true, effort: false, planMode: false },
  },
  {
    id: "xai",
    label: "xAI",
    adapter: "openai-compat",
    auth: "api-key",
    baseUrl: "https://api.x.ai/v1",
    keyEnv: "XAI_API_KEY",
    capabilities: { tools: true, images: false, audio: false, streaming: true, effort: false, planMode: false },
  },
  // Local / Self-hosted (no API key required).
  {
    id: "ollama",
    label: "Ollama (Local)",
    adapter: "openai-compat",
    auth: "none",
    baseUrl: "http://127.0.0.1:11434/v1",
    capabilities: { tools: true, images: false, audio: false, streaming: true, effort: false, planMode: false },
  },
  {
    id: "lmstudio",
    label: "LM Studio (Local)",
    adapter: "openai-compat",
    auth: "none",
    baseUrl: "http://127.0.0.1:1234/v1",
    capabilities: { tools: false, images: false, audio: false, streaming: true, effort: false, planMode: false },
  },
  {
    id: "vllm",
    label: "vLLM / Custom OpenAI",
    adapter: "openai-compat",
    auth: "api-key",
    baseUrl: "http://127.0.0.1:8000/v1",
    capabilities: { tools: true, images: false, audio: false, streaming: true, effort: false, planMode: false },
  },
];

export function getTemplate(id) {
  return PROVIDER_TEMPLATES.find((t) => t.id === id) || null;
}

export function listProviders(profiles = []) {
  const custom = profiles.map((p) => {
    const tpl = getTemplate(p.template) || null;
    return {
      id: `profile:${p.name}`,
      name: p.name,
      label: p.label || p.name,
      adapter: p.adapter || tpl?.adapter || "openai-compat",
      auth: p.auth || tpl?.auth || "api-key",
      baseUrl: p.baseUrl,
      model: p.model || "",
      keyEnv: p.keyEnv || "",
      capabilities: tpl?.capabilities || {
        tools: false,
        images: false,
        audio: false,
        streaming: true,
        effort: false,
        planMode: false,
      },
      custom: true,
    };
  });
  return [...PROVIDER_TEMPLATES.filter((t) => t.adapter === "cli"), ...custom];
}
