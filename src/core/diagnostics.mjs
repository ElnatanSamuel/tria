import {authState} from "../agents/auth-state.mjs";
import {probeGuard} from "../agents/guard.mjs";
import { resolveTool } from "./process.mjs";
import os from "node:os";
import { execTool } from "../core/process.mjs";
import { detect } from "../agents/providers.mjs";
import { envFor, gatewayConfigured } from "../agents/profiles.mjs";
import { mcpArgs, redact } from "./tools.mjs";
import { listProfiles } from "./keychain.mjs";
import { validateBaseUrl } from "../agents/registry.mjs";

export function advice(error) {
  const output = redact(error?.message || error);
  const flag = output.match(
    /^.*(?:flags? provided but not defined|unknown (?:option|flag)|unrecognized (?:option|argument))[^\n]*/im,
  );
  if (flag)
    return (
      flag[0].trim().slice(0, 300) + "\nRun /doctor to check CLI compatibility."
    );
  const msg = output.slice(-800);
  if (/session not found|could not resume Antigravity/i.test(msg))
    return msg.includes("/detach") ? msg : msg + "\nUse /detach to start a fresh provider thread.";
  const hint = /ENOENT|not found/i.test(msg)
    ? "Run /doctor and check the CLI is on PATH."
    : /unauth|sign.in|login|401|403/i.test(msg)
      ? "Use /auth for this provider, then retry."
      : /rate.limit|429|quota/i.test(msg)
        ? "Check /usage or switch providers."
        : /thread|conversation.*(missing|invalid)/i.test(msg)
          ? "Use /detach to start fresh provider threads."
          : /timeout|timed out|ECONN/i.test(msg)
            ? "Check connectivity and the provider status."
            : "";
  return [msg, hint].filter(Boolean).join("\n");
}
export async function probeEndpoint({ baseUrl, apiKey, model, fetchImpl = fetch, signal, localOnly = false } = {}) {
  let safeBase;
  try {
    safeBase = validateBaseUrl(baseUrl, { requireAuth: Boolean(apiKey), localOnly });
  } catch (e) {
    return { ok: false, kind: "routing", message: e.message || "Invalid base URL." };
  }
  const target = new URL("models", safeBase.endsWith("/") ? safeBase : safeBase + "/").href;
  const timeout = AbortSignal.timeout(10000);
  const reqSignal = signal ? AbortSignal.any([signal, timeout]) : timeout;
  try {
    const res = await fetchImpl(target, {
      method: "GET",
      headers: apiKey ? { Authorization: `Bearer ${apiKey}` } : {},
      redirect: "error",
      signal: reqSignal,
    });
    if (res.status === 401 || res.status === 403)
      return { ok: false, kind: "auth", status: res.status, message: "Authentication rejected (check API key)." };
    if (res.status === 402 || res.status === 429)
      return { ok: false, kind: "billing", status: res.status, message: "Billing, quota, or rate limit error." };
    if (res.status === 404)
      return { ok: false, kind: "routing", status: res.status, message: "Endpoint route not found (404)." };
    if (!res.ok)
      return { ok: false, kind: "routing", status: res.status, message: `HTTP ${res.status} from endpoint.` };
    let body;
    try {
      body = await res.json();
    } catch {
      return { ok: false, kind: "format", status: res.status, message: "Endpoint did not return valid JSON." };
    }
    if (!body || !Array.isArray(body.data)) {
      return { ok: false, kind: "format", status: res.status, message: "Unexpected response format (expected OpenAI-style { data: [] })." };
    }
    const hasModel = !model || body.data.some((m) => m?.id === model);
    return {
      ok: true,
      kind: "ok",
      status: res.status,
      message: hasModel
        ? `Connected (${body.data.length} models listed).`
        : `Connected, but model "${model}" was not listed.`,
    };
  } catch (err) {
    return { ok: false, kind: "routing", message: redact(err?.message || "Connection failed.") };
  }
}

export async function doctor(signal) {
  const rows = [
    "Node " +
      process.version +
      " · " +
      process.platform +
      " · " +
      (Number(process.versions.node.split(".")[0]) >= 22
        ? "compatible"
        : "requires Node 22+"),
  ];
  rows.push(
    "Git · " +
      (resolveTool("git")
        ? "installed"
        : "missing · needed for Parallel and checkpoints"),
  );
  if (process.platform !== "darwin") {
    rows.push(
      "Voice · FFmpeg " +
        (resolveTool("ffmpeg") ? "installed" : "missing") +
        " · whisper-cli " +
        (process.env.TRIA_WHISPER_CLI
          ? "custom path"
          : resolveTool("whisper-cli")
            ? "installed"
            : "missing"),
    );
    if (process.platform === "linux")
      rows.push(
        "Image paste · " +
          (resolveTool("wl-paste") || resolveTool("xclip")
            ? "available tool"
            : "install wl-clipboard or xclip"),
      );
  }
  try{rows.push("Read-only · "+await probeGuard(signal))}
  catch(e){signal?.throwIfAborted();rows.push("Read-only guard FAILED · "+e.message)}
  rows.push("Codex · native read-only sandbox checked on each restricted thread");
  await Promise.all(
    ["codex", "claude", "gemini", "agy"].map(async (a) => {
      if (!detect(a)) {
        rows.push(a + " · missing · /auth " + a);
        return;
      }
      const check = async (args) => {
        signal?.throwIfAborted();
        const { stdout, stderr } = await execTool(a, args, {
          cwd: os.tmpdir(),
          signal,
          timeout: 10000,
          env: envFor(a, os.tmpdir()),
          maxBuffer: 500000,
        });
        return stdout || stderr;
      };
      const get = async (args) => check(args).catch(() => null);
      const help = await get(["--help"]);
      const version = await get(["--version"]);
      const expected = {
        claude: "--permission-mode",
        gemini: "--approval-mode",
        agy: "acp",
        codex: "app-server",
      }[a];
      const auth=(await authState(a,execTool,signal)).label;
      const list = await get(["mcp", "list"]);
      const status =
        list === null
          ? "check failed"
          : !list.trim() || /no .*servers|none configured/i.test(list)
            ? "none"
            : "listed";
      rows.push(
        [
          a,
          version?.trim().split("\n")[0].slice(0, 70) || "version unknown",
          help?.includes(expected) ? "CLI supported" : "verify " + expected,
          auth,
          "MCP " + status,
        ].join(" · "),
      );
    }),
  );
  rows.push(
    "Custom Gateway (experimental) · " +
      (gatewayConfigured() ? "configured" : "off"),
  );
  const profiles = listProfiles();
  if (profiles.length) {
    rows.push(
      "API profiles · " +
        profiles.map((p) => `${p.name} (${new URL(p.baseUrl).host})`).join(", "),
    );
  }
  return rows.join("\n");
}

// Probe only an explicitly supplied HTTP endpoint. Never invoke its tools.
export async function testMcp(url, signal) {
  mcpArgs("codex", "add", "probe", url);
  const headers = {
    "Content-Type": "application/json",
    Accept: "application/json, text/event-stream",
  };
  let id = 0;
  async function rpc(method, params = {}, notify = false) {
    const request = { jsonrpc: "2.0", method, params };
    if (!notify) request.id = ++id;
    const response = await fetch(url, {
      method: "POST",
      headers,
      redirect: "error",
      signal: signal
        ? AbortSignal.any([signal, AbortSignal.timeout(10000)])
        : AbortSignal.timeout(10000),
      body: JSON.stringify(request),
    });
    if (!response.ok)
      throw Error("MCP " + method + " failed · HTTP " + response.status);
    const session = response.headers.get("mcp-session-id");
    if (session) headers["Mcp-Session-Id"] = session;
    if (notify) {
      await response.body?.cancel();
      return;
    }
    const sse = response.headers
      .get("content-type")
      ?.includes("text/event-stream");
    let body = "";
    const decoder = new TextDecoder();
    for await (const chunk of response.body) {
      body += decoder.decode(chunk, { stream: true });
      if (body.length > 1000000) throw Error("MCP response too large.");
      if (sse) {
        const blocks = body.split(/\r?\n\r?\n/);
        body = blocks.pop();
        for (const block of blocks) {
          const data = block
            .split(/\r?\n/)
            .filter((l) => l.startsWith("data:"))
            .map((l) => l.slice(5).trimStart())
            .join("\n");
          if (!data) continue;
          let event;
          try {
            event = JSON.parse(data);
          } catch {
            continue;
          }
          if (!event || typeof event !== "object") continue;
          if (event.id === request.id && "result" in event) return event.result;
          if (event.id === request.id && event.error)
            throw Error("MCP rejected " + method);
        }
      }
    }
    let result;
    try {
      result = JSON.parse(body);
    } catch {
      throw Error("Invalid MCP response for " + method);
    }
    if (
      !result ||
      typeof result !== "object" ||
      result.id !== request.id ||
      !("result" in result)
    )
      throw Error("MCP rejected " + method);
    return result.result;
  }
  const hello = await rpc("initialize", {
    protocolVersion: "2025-06-18",
    capabilities: {},
    clientInfo: { name: "tria", version: "0.8.0-beta.2" },
  });
  if (hello.protocolVersion)
    headers["MCP-Protocol-Version"] = hello.protocolVersion;
  await rpc("notifications/initialized", {}, true);
  const names = [];
  let cursor;
  if (hello.capabilities?.tools)
    do {
      const page = await rpc("tools/list", cursor ? { cursor } : {});
      names.push(...(page.tools || []).map((t) => t.name));
      cursor = page.nextCursor;
    } while (cursor && id < 12);
  return (
    "Connected · " +
    (hello.serverInfo?.name || "MCP server") +
    " · " +
    names.length +
    " tools" +
    (cursor ? " (partial)" : "") +
    "\n" +
    names.join("\n")
  );
}
