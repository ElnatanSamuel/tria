import { spawnSync } from "node:child_process";
const suites = [
  "tests/platform.test.mjs",
  "tests/runtime.test.mjs",
  "tests/api.test.mjs",
  "tests/tests.mjs",
  "tests/interaction.test.mjs",
];
const result = spawnSync(
  process.execPath,
  ["--test", "--test-reporter=tap", ...suites],
  { encoding: "utf8", maxBuffer: 16 * 1024 * 1024 },
);
if (result.error) throw result.error;
process.stdout.write(result.stdout);
process.stderr.write(result.stderr);
const required = [
  "OS guard blocks create",
  "Workflow and Parallel enforce",
  "Manual gates every edit",
  "Plan rejects edits",
  "Plan and workflow reviews",
  "Codex subprocess refuses",
  "Manual validates native paths",
  "parallel runs agents in isolated",
  "one-shot Full access",
];
const passed = result.stdout
  .split(/\r?\n/)
  .filter((line) => /^ok \d+ - /.test(line) && !/# (?:SKIP|TODO)/i.test(line));
const missing = required.filter(
  (name) => !passed.some((line) => line.includes(" - " + name)),
);
if (
  missing.length ||
  !/^# skipped 0\s*$/m.test(result.stdout) ||
  !/^# todo 0\s*$/m.test(result.stdout)
) {
  console.error(
    "Test coverage incomplete. Skipped tests or missing permission checks:",
    missing,
  );
  process.exitCode = 1;
} else process.exitCode = result.status ?? 1;
