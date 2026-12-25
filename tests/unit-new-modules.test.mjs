import assert from "node:assert/strict";
import test from "node:test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { validBranchName, detectDeployTargets, generateDeployWorkflow } from "../src/core/git-ops.mjs";
import { isReadOnlySql, rowsToMarkdownTable } from "../src/core/db-ops.mjs";
import { classifyTaskScope } from "../src/core/task-scope.mjs";
import { compactPromptText } from "../src/core/prompts.mjs";
import { pickAutoRoute, applyAutoRouting } from "../src/core/auto-model.mjs";
import { commandRoute } from "../src/core/tasks.mjs";

test("validBranchName rejects unsafe git branch names", () => {
  assert.equal(validBranchName("feat/login-flow"), true);
  assert.equal(validBranchName("fix/issue-12"), true);
  assert.equal(validBranchName("-bad"), false);
  assert.equal(validBranchName("feat..main"), false);
  assert.equal(validBranchName("a b"), false);
  assert.equal(validBranchName("branch.lock"), false);
});

test("detectDeployTargets & generateDeployWorkflow detect stack files", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "tria-deploy-"));
  try {
    fs.writeFileSync(path.join(dir, "fly.toml"), "app = 'demo'\n");
    fs.writeFileSync(path.join(dir, "Dockerfile"), "FROM node:22\n");
    const targets = detectDeployTargets(dir);
    assert.equal(targets.find((t) => t.id === "fly")?.detected, true);
    assert.equal(targets.find((t) => t.id === "docker")?.detected, true);
    assert.equal(targets.find((t) => t.id === "vercel")?.detected, false);
    const fly = generateDeployWorkflow(dir, "fly");
    assert.match(fly.content, /setup-flyctl@1\.5/);
    assert.deepEqual(fly.secrets, ["FLY_API_TOKEN"]);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("isReadOnlySql allows SELECT/PRAGMA info and blocks writes", () => {
  assert.equal(isReadOnlySql("SELECT id, name FROM users LIMIT 10"), true);
  assert.equal(isReadOnlySql("PRAGMA table_info('users')"), true);
  assert.equal(isReadOnlySql("PRAGMA writable_schema = ON"), false);
  assert.equal(isReadOnlySql("DELETE FROM users"), false);
  assert.equal(isReadOnlySql("SELECT 1; DROP TABLE users"), false);
});

test("rowsToMarkdownTable formats rows and handles empty results", () => {
  assert.equal(rowsToMarkdownTable([]), "_0 rows returned._");
  const md = rowsToMarkdownTable([{ id: 1, name: "a|b" }]);
  assert.match(md, /\| id \| name \|/);
  assert.match(md, /\| 1 \| a\\\|b \|/);
});

test("classifyTaskScope ignores simple queries and detects app/feature builds", () => {
  assert.equal(classifyTaskScope("how does auth work?"), null);
  assert.equal(classifyTaskScope("fix typo in readme"), null);
  const app = classifyTaskScope(
    "build a mobile app with user login database and push notifications",
  );
  assert.equal(app?.scope, "app");
  assert.equal(app?.isMobile, true);
  assert.equal(app?.hasUi, true);
});

test("compactPromptText removes filler while preserving code blocks", () => {
  const out = compactPromptText(
    "Could you please help me fix `const x = 1;  // keep` thank you in advance!",
  );
  assert.equal(out.includes("`const x = 1;  // keep`"), true);
  assert.equal(/thank you/i.test(out), false);
});

test("pickAutoRoute and applyAutoRouting respect signals, eco mode, and localOnly", () => {
  const installed = ["codex", "claude", "agy", "gemini"];
  const audio = pickAutoRoute({ prompt: "transcribe this", hasAudio: true, installed });
  assert.equal(["agy", "gemini"].includes(audio.a), true);

  const local = pickAutoRoute({
    prompt: "audit security and race conditions",
    installed,
    db: { localOnly: true, economyMode: true },
    fallbackAgent: "api",
  });
  assert.equal(local.a, "api");
  assert.equal(local.effort, "medium");

  const wf = applyAutoRouting(
    [
      { role: "code", a: "codex" },
      { role: "review", a: "codex" },
    ],
    { prompt: "build dashboard UI layout", installed, db: {}, fallbackAgent: "codex" },
  );
  assert.equal(wf.steps.length, 2);
  assert.notEqual(wf.steps[0].a, wf.steps[1].a);
});

test("commandRoute treats /attach and /inject as immediate", () => {
  assert.equal(commandRoute("/attach", "shot.png"), "immediate");
  assert.equal(commandRoute("/inject", "use sqlite"), "immediate");
});
