import { spawnSync } from "node:child_process";
const suites = [
  "tests/platform.test.mjs",
  "tests/tests.mjs",
  "tests/interaction.test.mjs",
];
const result = spawnSync(process.execPath, ["--test", ...suites], {
  stdio: "inherit",
});
if (result.error) throw result.error;
process.exitCode = result.status ?? 1;
