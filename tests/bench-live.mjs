// One pair per provider. Fresh threads let us count Codex's full thread usage.
import { randomUUID } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { run } from "../src/agents/engines.mjs";
import { claudeRoute } from "../src/agents/profiles.mjs";
import { tokens } from "../src/core/usage.mjs";
import { promptFor } from "../src/core/prompts.mjs";

const args = process.argv.slice(2);
const providers = args.filter((x) => ["codex", "agy", "claude"].includes(x));
assert(
  args.every(
    (x) =>
      providers.includes(x) ||
      ["--live", "--gateway", "--reverse", "--tools"].includes(x),
  ),
  "Unexpected argument",
);
assert.equal(new Set(providers).size, providers.length);
const live = args.includes("--live");
if (live) assert(providers.length, "Specify codex, claude or agy");
const tools = args.includes("--tools");
const root = process.cwd();
const tmp = fs.realpathSync(
  fs.mkdtempSync(path.join(os.tmpdir(), "tria-pair-")),
);
const marker = randomUUID();
const code = "export function qualifies(cents) { return cents > 2500; }";
try {
  process.chdir(tmp);
  if (
    live &&
    providers.includes("claude") &&
    claudeRoute() &&
    !args.includes("--gateway")
  )
    throw Error(
      "Custom Claude route detected. Review it before using --gateway.",
    );
  fs.writeFileSync(
    "pricing.mjs",
    tools ? code + "\n// verification: " + marker : code,
  );
  fs.writeFileSync(
    "pricing.test.mjs",
    `
import test from "node:test";
import assert from "node:assert/strict";
import {qualifies} from "./pricing.mjs";
for(let n=2440;n<=2560;n++)test("qualifies for amount "+n,()=>assert.equal(qualifies(n),n>=2500));
`,
  );
  const test = spawnSync(
    process.execPath,
    ["--test", "--test-reporter=tap", "pricing.test.mjs"],
    {
      encoding: "utf8",
      env: { ...process.env, NODE_OPTIONS: "", FORCE_COLOR: "0" },
    },
  );
  assert.equal(test.status, 1);
  assert.match(test.stdout, /# fail 1\b/);
  const log = test.stdout
    .replaceAll(tmp, "<fixture>")
    .replaceAll("\r\n", "\n")
    .replace(/duration_ms: [\d.]+/g, "duration_ms: 1");
  fs.unlinkSync("pricing.test.mjs");
  const fields = {
    role: "review",
    history: [],
    request:
      "Identify the only failing test and fix the comparison. Reply with just a JSON object with keys test (test number), cents (failing amount), operator (correct JS comparison operator).",
    custom: {
      label: "Review",
      instruction: tools
        ? "Read pricing.mjs only. Include a fourth JSON key marker with the verification UUID from its comment. No other files or actions."
        : "Use only the supplied data, no tools. Source: " + code,
      outputs: [{ step: "Test", output: log }],
    },
  };
  const prompts = [false, true].map((compact) =>
    promptFor({ ...fields, compact }),
  );
  assert(prompts.every((p) => !p.includes(marker)));
  assert(prompts[1].length < prompts[0].length);
  for (const p of prompts)
    assert.match(p, /not ok 61 - qualifies for amount 2500/);
  console.log(
    "Prompt bytes (baseline, optimized)",
    prompts.map((x) => Buffer.byteLength(x)),
  );
  if (!live) console.log("Fixture verified. No provider requests.");
  for (const a of live ? providers : []) {
    const rows = [];
    const order = args.includes("--reverse") ? [1, 0] : [0, 1];
    for (const i of order) {
      const start = performance.now();
      let total,
        events = 0;
      try {
        const reply = await run(
          a,
          "",
          prompts[i],
          [],
          AbortSignal.timeout(120000),
          () => {},
          "review",
          {
            mode: "plan",
            cwd: tmp,
            ask: async () => 0,
            onStep: () => events++,
            onThreadUsage: (v) => {
              if (v) total = v;
            },
          },
        );
        const u = a === "codex" ? total : reply.usage;
        const { input, output, cache, total: reported } = tokens(u);
        const write = u?.cache_creation_input_tokens;
        const processed =
          a === "claude" &&
          Number.isFinite(input) &&
          Number.isFinite(cache) &&
          Number.isFinite(write)
            ? input + cache + write
            : a === "claude"
              ? undefined
              : input;
        let answer;
        try {
          answer = JSON.parse(reply.text.match(/\{[^{}]*\}/)?.[0]);
        } catch {}
        const correct =
          Number(answer?.test) === 61 &&
          Number(answer?.cents) === 2500 &&
          answer?.operator === ">=" &&
          (!tools || answer?.marker === marker);
        rows[i] = {
          provider: a,
          variant: i ? "optimized" : "baseline",
          model: reply.model,
          ms: Math.round(performance.now() - start),
          events,
          correct,
          verifiedRead: tools ? answer?.marker === marker : undefined,
          input,
          cache,
          write,
          processed,
          output,
          reported,
        };
        console.log(JSON.stringify(rows[i]));
      } catch (e) {
        console.error(
          a,
          i ? "optimized" : "baseline",
          String(e.message).slice(0, 240),
        );
        process.exitCode = 1;
      }
    }
    const [b, o] = rows;
    if (
      b?.correct &&
      o?.correct &&
      b.model === o.model &&
      (tools || (!b.events && !o.events)) &&
      b.processed > 0 &&
      Number.isFinite(o.processed)
    ) {
      console.log(
        a,
        "processed input reduction",
        (((b.processed - o.processed) * 100) / b.processed).toFixed(1) + "%",
      );
    } else
      console.log(a, "Inconclusive. Check answers, model and reported usage.");
  }
} finally {
  process.chdir(root);
  fs.rmSync(tmp, { recursive: true, force: true });
}
