import { guardedSpawn } from "./guard.mjs";
import { spawnSync, resolveTool } from "../core/process.mjs";
import { gatewayConfigured, envFor } from "./profiles.mjs";
const login = {
  codex: ["login"],
  claude: ["auth", "login"],
  gemini: [],
  agy: ["login"],
};
export function authenticate(agent) {
  if (agent === "claude" && gatewayConfigured())
    throw Error(
      "Custom Claude endpoint detected. Use /claude directly or remove the gateway before native sign-in.",
    );
  if (!Object.hasOwn(login, agent)) throw Error("Pick a native agent.");
  const env = envFor(agent);
  let args = login[agent];
  let canCheck = false;
  if (agent === "agy") {
    const help = (flags) => {
      const r = spawnSync(agent, [...flags, "--help"], {
        env, encoding: "utf8", timeout: 5000, stdio: ["ignore", "pipe", "pipe"],
      });
      return r.status === 0 ? r.stdout + r.stderr : "";
    };
    if (/^\s*login(?:\s|$)/m.test(help([]))) {
      canCheck = /--status\b/.test(help(["login"]));
    } else if (/--login\b/.test(help(["acp"]))) {
      args = ["acp", "--login"];
    } else {
      throw Error("No supported Antigravity login command detected. Check agy --help or update Antigravity.");
    }
  }
  const result = spawnSync(agent, args, { stdio: "inherit", env });
  if (result.error) throw result.error;
  if (result.status === 0) return;
  if (agent !== "agy") throw Error("Login closed. Check the native CLI.");
  const reason = result.signal || "exit " + result.status;
  if (canCheck && spawnSync(agent, ["login", "--status"], {
    stdio: "ignore", env, timeout: 5000,
  }).status === 0)
    throw Error("Antigravity sign-in closed (" + reason + "). An account is still signed in. Use /doctor to check.");
  throw Error("Antigravity sign-in stopped (" + reason + "). Run agy " +
    args.join(" ") + " in your terminal to see the provider message.");
}
export function hasRtk() {
  if (!resolveTool("rtk")) return false;
  return (
    spawnSync("rtk", ["--version"], { stdio: "ignore", timeout: 2500 })
      .status === 0
  );
}

// Hand terminal ownership to Google for prompts that its JSON stream cannot answer.
export async function openGoogle({ agent, model, flags }) {
  if (!["gemini", "agy"].includes(agent))
    throw Error("Unsupported native handoff");
  if (flags.includes("plan")) {
    const { child } = guardedSpawn(
      agent,
      [...flags, ...(model ? ["--model", model] : [])],
      "plan",
      { stdio: "inherit", env: envFor(agent) },
    );
    const code = await new Promise((resolve, reject) => {
      child.once("error", reject);
      child.once("close", resolve);
    });
    if (code !== 0)
      throw Error("Restricted native session failed. Check /doctor.");
    return;
  }
  const result = spawnSync(
    agent,
    [...flags, ...(model ? ["--model", model] : [])],
    { stdio: "inherit", env: envFor(agent) },
  );
  if (result.error) throw result.error;
  if (result.status !== 0)
    throw Error("Native session closed. Check your CLI version.");
}
