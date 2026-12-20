import {openEditor} from "./links.mjs";
import { selectEffort } from "./effort.mjs";
import { effortLabel, savedEffort } from "../agents/effort.mjs";
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { gatewayConfigured } from "../agents/profiles.mjs";
import { roles, rules, readDoc, mcp, mcpArgs } from "../core/tools.mjs";
import { installed, models } from "../agents/engines.mjs";
import { policy } from "../core/project.mjs";
export function createMenus({ agent, ask, pick, add, work, set, save, db }) {
  function configure(role) {
    const available = installed.filter(
      (a) => a !== "free" || gatewayConfigured(),
    );
    if (!available.length) return add("Setup", "Install a CLI first.");
    pick(role + "   /   Choose agent", available, async (a) => {
      work("Loading " + a);
      let ids = [];
      try {
        ids = await models(a);
      } catch {}
      work("");
      const store = async (model) => {
        const id = model === "default" ? "" : model;
        const old = db.roles[role];
        const current =
          old?.a === a && old.model === id
            ? old.effort
            : savedEffort(db, a, id);
        let effort;
        try {
          effort = await selectEffort(a, id, ask, current);
        } catch (e) {
          if (!e.message.startsWith("Cancelled")) add("Effort", e.message);
          return;
        }
        db.roles[role] = { a, model: id, effort };
        save();
        settings(role === "improve");
      };
      pick(
        role + "   /   " + a + "   /   Choose model",
        [
          ...new Set(
            [
              "default",
              db.choices[a],
              ...Object.values(db.roles)
                .filter((v) => v?.a === a)
                .map((v) => v.model),
              ...(db.recent[a] || []),
              ...ids,
            ].filter(Boolean),
          ),
          "Custom model…",
        ],
        (m) =>
          m.endsWith("…") ? set("/role " + role + " " + a + " ") : store(m),
      );
    });
  }
  function settings(opt = false) {
    const title = (r) => {
      const v = db.roles[r];
      return (
        r.padEnd(10) +
        (v
          ? v.a + " / " + (v.model || "default") + effortLabel(v.effort)
          : agent +
            " / " +
            (db.choices[agent] || "default") +
            effortLabel(savedEffort(db, agent, db.choices[agent])) +
            " (current)")
      );
    };
    const rows = opt
      ? [
          title("improve"),
          "Off",
          "Preview before sending",
          "Always improve before sending",
        ]
      : roles.slice(0, 3).map(title).concat(["Run /workflow <task>…"]);
    pick(
      opt
        ? "PROMPT IMPROVEMENT  /  " +
            (db.improve || "off") +
            "  ·  one extra call"
        : "WORKFLOW  /  Choose agent and model per stage",
      rows,
      (_, i) => {
        if (opt && i === 0) return configure("improve");
        if (!opt && i < 3) return configure(roles[i]);
        if (!opt && i === 3) return set("/workflow ");
        db.improve = ["off", "preview", "always"][i - 1];
        save();
        add("Settings saved", "Prompt improvement · " + db.improve);
      },
    );
  }
  function docs() {
    pick(
      "PROJECT RULES  /  TRIA.md goes to every agent",
      rules.map((f) => f + (fs.existsSync(f) ? "" : "   + create")),
      (_, i) => {
        const f = rules[i];
        pick(f, ["Read here", "Open in editor"], (_, n) => {
          try {
            if (policy().blocked(f)) throw Error("Excluded by project rules.");
            if (!fs.existsSync(f)) {
              if (!n)
                return add(
                  f,
                  "No file yet. Choose Open in editor to create it.",
                );
              fs.writeFileSync(f, "# Project instructions\n", { flag: "wx" });
            }
            const text = readDoc(f);
            if (!n) return add(f, text || "(empty)", true);
            if (process.platform === "win32")return openEditor(f).catch(e=>add("Rules",e.message));
            if (process.platform === "darwin")
              execFileSync("open", ["-t", path.resolve(f)]);
            else
              execFileSync("xdg-open", [path.resolve(f)], { stdio: "ignore" });
          } catch (e) {
            add("Rules", e.message);
          }
        });
      },
    );
  }
  function servers(arg) {
    if (!arg)
      return pick(
        "MCP   /   " + agent,
        [
          "List servers",
          "Add HTTP server…",
          "Remove server…",
          "Test HTTP connection and list tools…",
        ],
        (_, i) =>
          i
            ? set(["", "/mcp add ", "/mcp remove ", "/mcp test "][i])
            : servers("list"),
      );
    try {
      const args = mcpArgs(agent, ...arg.split(/\s+/));
      const connect = async () => {
        work("MCP · " + agent);
        try {
          add(agent + " / MCP", await mcp(agent, args));
        } catch (e) {
          add("MCP", e.message.slice(0, 300));
        } finally {
          work("");
        }
      };
      if (args[1] === "list") return connect();
      pick(
        agent + " · " + args.join(" ") + " · changes native configuration",
        ["Cancel", "Confirm change"],
        (_, i) => {
          if (i) void connect();
        },
      );
    } catch (e) {
      add("MCP", e.message);
    }
  }

  return { settings, docs, servers };
}
