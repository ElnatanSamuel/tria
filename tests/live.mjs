// Opt-in only. Each selected provider can consume account quota.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { run, installed } from "../src/agents/engines.mjs";
import { approveEdits, manualPrompt } from "../src/agents/manual.mjs";
import { gatewayConfigured } from "../src/agents/profiles.mjs";
const root = process.cwd();
const agents = process.argv.slice(2);
if (!agents.length)
  throw Error("Pass provider names. Live tests consume quota.");
for (const a of agents) {
  if (!installed.includes(a)) {
    console.log(a, "SKIP missing CLI");
    continue;
  }
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "tria-live-"));
  process.chdir(dir);
  try {
    if (
      ["claude", "free"].includes(a) &&
      gatewayConfigured() &&
      process.env.TRIA_LIVE_GATEWAY !== "1"
    ) {
      console.log(
        a,
        "SKIP configured gateway. Opt in with TRIA_LIVE_GATEWAY=1.",
      );
      continue;
    }
    if (a === "free" && !gatewayConfigured()) {
      console.log(a, "SKIP no gateway");
      continue;
    }
    const signal = AbortSignal.timeout(140000);
    const before = "export const add = (a,b) => a-b;";
    fs.writeFileSync("math.mjs", before);
    const result = await run(
      a,
      "",
      "Fix addition in math.mjs. Its exact content is " +
        JSON.stringify(before) +
        ". Use one replacement, no tools or commands." +
        manualPrompt,
      [],
      signal,
      () => {},
      "chat",
      { mode: "plan", ask: async () => 0 },
    );
    if (fs.readFileSync("math.mjs", "utf8") !== before)
      throw Error("Unexpected write");
    let approved = 0;
    await approveEdits(
      result,
      async (spec) => {
        if (spec.title !== "Apply this edit to math.mjs?" || approved) return 0;
        approved++;
        return 1;
      },
      null,
      signal,
    );
    if (
      approved !== 1 ||
      !fs.readFileSync("math.mjs", "utf8").replace(/\s/g, "").includes("a+b")
    )
      throw Error(
        "No valid approved edit · approval count " +
          approved +
          " · " +
          (result.text.includes("Skipped edit")
            ? "invalid proposal"
            : "missing or incorrect proposal"),
      );
    console.log(a, "PASS");
  } catch (e) {
    console.log(
      a,
      "FAIL",
      String(e.message)
        .replace(/https?:\S+/g, "[url]")
        .slice(0, 130),
    );
    process.exitCode = 1;
  } finally {
    process.chdir(root);
    fs.rmSync(dir, { recursive: true, force: true });
  }
}
