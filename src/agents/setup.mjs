import { guardedSpawn } from "./guard.mjs";
import { spawnSync, resolveTool } from "../core/process.mjs";
import { gatewayConfigured, envFor } from "./profiles.mjs";
const login = {
  codex: ["login"],
  claude: ["auth", "login"],
  gemini: [],
  agy: [],
};
export function authenticate(agent) {
  if (agent === "claude" && gatewayConfigured())
    throw Error(
      "Custom Claude endpoint detected. Use /claude directly or remove the gateway before native sign-in.",
    );
  if (!Object.hasOwn(login, agent)) throw Error("Pick a native agent.");
  const result = spawnSync(agent, login[agent], {
    stdio: "inherit",
    env: envFor(agent),
  });
  if (result.error) throw result.error;
  if (result.status !== 0) throw Error("Login closed. Check the native CLI.");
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
