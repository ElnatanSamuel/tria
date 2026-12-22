import fs from "node:fs";
import os from "node:os";
import path from "node:path";

// Some RTK versions return Claude's status for other providers' --show calls.
// Only inspect hook commands. Never send provider config contents to the UI.
export function rtkConnections(home = os.homedir(), env = process.env) {
  const config = {
    codex: [
      env.CODEX_HOME || path.join(home, ".codex"),
      "hooks.json",
      "PreToolUse",
    ],
    claude: [
      env.CLAUDE_CONFIG_DIR || path.join(home, ".claude"),
      "settings.json",
      "PreToolUse",
    ],
    agy: [
      path.join(home, ".gemini/config/plugins/rtk"),
      "hooks.json",
      "PreToolUse",
    ],
    gemini: [path.join(home, ".gemini"), "settings.json", "BeforeTool"],
  };
  return Object.keys(config).filter((id) => {
    const [dir, name, event] = config[id];
    try {
      const file = path.join(dir, name);
      const stat = fs.statSync(file);
      if (!stat.isFile() || stat.size > 2_000_000) return false;
      const data = JSON.parse(fs.readFileSync(file, "utf8"));
      if (data.disableAllHooks) return false;
      const hooks =
        id === "agy" && data["rtk-rewrite"] ? data["rtk-rewrite"] : data.hooks;
      if (hooks?.enabled === false) return false;
      return hooks?.[event]?.some((group) =>
        group.hooks?.some((hook) => {
          const cmd = hook.command;
          if (typeof cmd !== "string") return false;
          if (id === "gemini" && /\brtk-hook-gemini\.sh\b/.test(cmd))
            return true;
          const match = cmd.match(/\brtk(?:\.exe)?["']?\s+hook\s+(\w+)\b/i);
          return match?.[1] === (id === "agy" ? "antigravity" : id);
        }),
      );
    } catch {
      return false;
    }
  });
}
