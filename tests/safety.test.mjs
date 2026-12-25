import test from "node:test";
import assert from "node:assert/strict";
import {
  scanDiffSecrets,
  isNotebookPath,
  notebookToText,
  diffNotebookText,
  assessBlastRadius,
} from "../src/core/safety.mjs";
import {
  summarizeVerifyFailure,
  reproducibilityHeader,
  exportEvidence,
  formatVerify,
} from "../src/core/verify.mjs";
import { isLocalEndpoint, validateBaseUrl } from "../src/agents/registry.mjs";

test("scanDiffSecrets detects added secrets and .env edits without leaking full key", () => {
  const fakeKey = "sk-proj-1234567890abcdefghijklmnop";
  const diff = `+++ b/config.js\n+const key = "${fakeKey}";\n-const old = "sk-proj-zzzzzzzzzzzzzzzzzzzzzzzz";`;
  const hits = scanDiffSecrets(diff, "config.js");
  assert.ok(hits.some((h) => h.label === "OpenAI / OpenRouter key"));
  assert.ok(hits.every((h) => !h.preview.includes(fakeKey)));

  const envHits = scanDiffSecrets("+FOO=bar", ".env.local");
  assert.ok(envHits.some((h) => h.label === ".env file modified"));
  assert.equal(scanDiffSecrets("+FOO=bar", ".env.example").length, 0);
});

test("notebookToText and diffNotebookText ignore noisy outputs and metadata", () => {
  assert.equal(isNotebookPath("analysis/run.ipynb"), true);
  assert.equal(isNotebookPath("src/app.py"), false);

  const nb1 = JSON.stringify({
    cells: [
      { cell_type: "code", execution_count: 1, outputs: [{ text: "old" }], source: ["x = 1\n"] },
    ],
  });
  const nb2 = JSON.stringify({
    cells: [
      { cell_type: "code", execution_count: 99, outputs: [{ text: "new noisy output" }], source: ["x = 1\n"] },
    ],
  });
  const nb3 = JSON.stringify({
    cells: [
      { cell_type: "code", execution_count: 100, outputs: [], source: ["x = 2\n"] },
    ],
  });

  assert.equal(notebookToText(nb1), notebookToText(nb2));
  assert.match(diffNotebookText(nb1, nb2), /unchanged/i);
  const changed = diffNotebookText(nb1, nb3);
  assert.match(changed, /-x = 1/);
  assert.match(changed, /\+x = 2/);
});

test("localOnly blocks remote API endpoints while allowing loopback", () => {
  assert.equal(isLocalEndpoint("http://127.0.0.1:11434/v1"), true);
  assert.equal(isLocalEndpoint("https://openrouter.ai/api/v1"), false);
  assert.equal(
    validateBaseUrl("http://localhost:11434/v1", { requireAuth: false, localOnly: true }),
    "http://localhost:11434/v1",
  );
  assert.throws(
    () => validateBaseUrl("https://openrouter.ai/api/v1", { localOnly: true }),
    /Local-only privacy mode/,
  );
});

test("summarizeVerifyFailure, formatVerify, reproducibilityHeader, and assessBlastRadius", () => {
  assert.match(summarizeVerifyFailure("Error: missing env DATABASE_URL"), /DATABASE_URL/);
  assert.match(summarizeVerifyFailure("Cannot find module 'zod'"), /zod/);
  assert.match(summarizeVerifyFailure("EADDRINUSE: port 3000"), /port/i);
  assert.match(summarizeVerifyFailure("error TS2322: Type string"), /Type error/);
  assert.match(summarizeVerifyFailure("AssertionError: expected 1 to equal 2"), /assertion/i);

  const formatted = formatVerify([
    { command: "npm test", status: "failed", durationMs: 1200, output: "AssertionError: boom" },
  ]);
  assert.match(formatted, /→ One or more tests failed an assertion\./);

  const envRows = reproducibilityHeader({ cwd: process.cwd(), env: { PYTHONHASHSEED: "42" } });
  assert.ok(envRows.some((r) => r.includes("**Node:**")));
  assert.ok(envRows.some((r) => r.includes("PYTHONHASHSEED=42")));

  const md = exportEvidence({ verify: [], files: ["a.js"], objective: "Fix bug" });
  assert.match(md, /## Environment/);

  assert.equal(assessBlastRadius([{ added: 10, removed: 5 }]).large, false);
  assert.equal(assessBlastRadius([{ added: 10, removed: 350 }]).large, true);
  assert.equal(assessBlastRadius(Array.from({ length: 11 }, () => ({ added: 1, removed: 1 }))).large, true);
});
