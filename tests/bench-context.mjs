// Local replay only. Never contact a provider or print prompt contents.
import fs from "node:fs";
import { watchChanges } from "../src/agents/activity.mjs";
import { promptFor } from "../src/core/prompts.mjs";
import { promptSavings, promptSize } from "../src/core/usage.mjs";

const log = fs.readFileSync(0, "utf8");
if (!log.includes("TAP version"))
  throw Error("Pipe a TAP test run into this benchmark.");
const request = "Check the regression test results and report any failures.";
const fields = {
  role: "review",
  request,
  history: [],
  custom: {
    label: "Review",
    instruction: "Report failures",
    outputs: [{ step: "Tests", output: log }],
  },
};
const sent = promptFor(fields);
const baseline = promptFor({ ...fields, compact: false });
const size = {
  ...promptSize(request, sent),
  baseline: Buffer.byteLength(baseline),
};
console.log(
  "Review handoff (UTF-8 bytes)",
  promptSavings([{ promptSize: size }]),
);
for (const label of ["Cold", "Warm"]) {
  const start = performance.now();
  const finish = await watchChanges(() => {}, {
    cooperative: true,
    snapshot: true,
  });
  await finish();
  console.log(label, "snapshot ms", Math.round(performance.now() - start));
}
