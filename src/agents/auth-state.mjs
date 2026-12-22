import os from "node:os";
import { execTool } from "../core/process.mjs";
import { envFor, gatewayConfigured } from "./profiles.mjs";
import { detect, providers } from "./providers.mjs";

const logoutArgs = {
  codex: ["logout"],
  claude: ["auth", "logout"],
  agy: ["logout"],
};
const labels = {
  in: "Signed in",
  out: "Signed out",
  unknown: "Status unavailable",
  managed: "Managed externally",
  missing: "Not installed",
};

// Never forward provider output (which can contain account identifiers or key fragments).
export async function authState(agent, run = execTool, signal) {
  if (!Object.hasOwn(providers, agent)) throw Error("Unknown provider.");
  const result = (status, canLogout = false) => ({
    status,
    label: labels[status],
    canLogout,
  });
  if (!detect(agent)) return result("missing");
  const env = envFor(agent);
  const external =
    agent === "claude" &&
    (gatewayConfigured() ||
      env.ANTHROPIC_API_KEY ||
      env.ANTHROPIC_AUTH_TOKEN ||
      env.CLAUDE_CODE_OAUTH_TOKEN);
  const managed = () => ({
    ...result("managed"),
    label: "Signed in · external",
  });
  if (
    agent === "gemini" &&
    (env.GEMINI_API_KEY || env.GOOGLE_API_KEY || env.GOOGLE_GENAI_USE_VERTEXAI)
  )
    return result("managed");
  const probe = async (args, environment = env) => {
    try {
      const { stdout, stderr } = await run(agent, args, {
        env: environment,
        signal,
        cwd: os.tmpdir(),
        timeout: 5000,
        maxBuffer: 250000,
      });
      return { ok: true, stdout, text: stdout + "\n" + stderr };
    } catch (e) {
      signal?.throwIfAborted();
      return {
        ok: false,
        code: e.code,
        stdout: e.stdout || "",
        text: (e.stdout || "") + "\n" + (e.stderr || ""),
      };
    }
  };
  const parse = (r, canLogout) => {
    if (
      /\b(not (?:logged in|signed in|authenticated)|signed out|logged out)\b/i.test(
        r.text,
      )
    )
      return result("out");
    if (r.ok && /\b(logged in|signed in|authenticated)\b/i.test(r.text))
      return result("in", canLogout);
    return result("unknown");
  };
  if (agent === "codex") return parse(await probe(["login", "status"]), true);
  if (agent === "claude") {
    const r = await probe(["auth", "status", "--json"]);
    try {
      const data = JSON.parse(r.stdout);
      if (data.loggedIn === true && r.ok) {
        if (!external && !["oauth_token", "api_key"].includes(data.authMethod))
          return result("in", true);
        // An injected token can mask an independent saved native login.
        const nativeEnv = { ...env };
        for (const key of Object.keys(nativeEnv))
          if (key.startsWith("ANTHROPIC_") || key === "CLAUDE_CODE_OAUTH_TOKEN")
            delete nativeEnv[key];
        const native = await probe(
          ["--setting-sources", "", "auth", "status", "--json"],
          nativeEnv,
        );
        if (native.ok) {
          try {
            if (JSON.parse(native.stdout).loggedIn === true)
              return result("in", true);
          } catch {}
        }
        return managed();
      }
      if (external) return result("managed");
      if (data.loggedIn === false) return result("out");
    } catch {}
    return result(external ? "managed" : "unknown");
  }
  const help = await probe(["--help"]);
  if (agent === "agy" && /^\s*login\s/m.test(help.text)) {
    const flags = await probe(["login", "--help"]);
    if (/--status\b/.test(flags.text)) {
      const r = await probe(["login", "--status"]);
      if (r.ok) return result("in", /^\s*logout\s/m.test(help.text));
      if (r.code === 1) return result("out");
    }
  }
  // Never send "auth status" to a CLI that could treat it as a paid prompt.
  if (agent === "gemini" && /^\s*(?:gemini )?auth\s/m.test(help.text)) {
    const flags = await probe(["auth", "--help"]);
    if (/^\s*(?:gemini auth )?status\s/m.test(flags.text))
      return parse(
        await probe(["auth", "status"]),
        /^\s*(?:gemini auth )?logout\s/m.test(flags.text),
      );
  }
  return result("unknown");
}

export async function logoutProvider(agent, run = execTool) {
  const current = await authState(agent, run);
  if (!current.canLogout)
    throw Error("Account status changed. Refresh before signing out.");
  try {
    await run(agent, logoutArgs[agent] || ["auth", "logout"], {
      env: envFor(agent),
      cwd: os.tmpdir(),
      timeout: 15000,
      maxBuffer: 250000,
    });
  } catch {
    throw Error("The provider could not sign out. Check the native CLI.");
  }
  return authState(agent, run);
}
