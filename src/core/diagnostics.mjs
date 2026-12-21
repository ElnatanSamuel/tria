import {probeGuard} from "../agents/guard.mjs";
import { resolveTool } from "./process.mjs";
import os from "node:os";
import { execTool } from "../core/process.mjs";
import { detect } from "../agents/providers.mjs";
import { envFor, gatewayConfigured } from "../agents/profiles.mjs";
import { mcpArgs, redact } from "./tools.mjs";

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
          env: envFor(a),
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
      let auth = "check in /auth";
      if (a === "codex")
        auth = /logged in/i.test((await get(["login", "status"])) || "")
          ? "signed in"
          : "login unconfirmed";
      if (a === "claude") {
        try {
          auth = JSON.parse(await check(["auth", "status", "--json"])).loggedIn
            ? "signed in"
            : "login required";
        } catch {
          auth = "login unconfirmed";
        }
      }
      if (a === "agy" && /^\s*login(?:\s|$)/m.test(help || "") &&
          /--status\b/.test((await get(["login", "--help"])) || "")) {
        try {
          await check(["login", "--status"]);
          auth = "signed in";
        } catch (error) {
          auth = error.code === 1 ? "login required" : "login unconfirmed";
        }
      }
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
