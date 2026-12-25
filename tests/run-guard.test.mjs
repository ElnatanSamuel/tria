import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  saveStageCheckpoint,
  loadStageCheckpoint,
  clearStageCheckpoint,
  shouldFanOut,
  buildWorkerPacket,
  summarizeWorkerResult,
  createFailFastBreaker,
  acquireSleepGuard,
} from "../src/core/run-guard.mjs";
import { isNetworkError, runWorkflow } from "../src/core/workflow.mjs";

test("stage checkpoint saves, loads, and clears atomically", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "tria-cp-"));
  try {
    assert.equal(loadStageCheckpoint(dir), null);
    saveStageCheckpoint(dir, {
      runId: "r1",
      stageIndex: 3,
      totalStages: 6,
      gitHead: "abc1234",
      verifyStatus: "passed",
      summary: "Built API route",
    });
    const loaded = loadStageCheckpoint(dir);
    assert.equal(loaded.stageIndex, 3);
    assert.equal(loaded.gitHead, "abc1234");
    assert.equal(loaded.verifyStatus, "passed");
    clearStageCheckpoint(dir);
    assert.equal(loadStageCheckpoint(dir), null);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("shouldFanOut, buildWorkerPacket, and summarizeWorkerResult stay compact and disjoint", () => {
  assert.equal(shouldFanOut([{ targetFiles: ["a.js"] }]), false);
  assert.equal(
    shouldFanOut([{ targetFiles: ["a.js"] }, { targetFiles: ["a.js", "b.js"] }]),
    false,
  );
  assert.equal(
    shouldFanOut([{ targetFiles: ["a.js"] }, { targetFiles: ["b.js"] }]),
    true,
  );

  const pkt = buildWorkerPacket({
    task: "Fix auth",
    targetFiles: ["a.js", "a.js", "b.js"],
    constraints: ["No breaking changes"],
    record: { objective: "Ship auth", decisions: ["d1", "d2", "d3", "d4", "d5", "d6", "d7"] },
  });
  assert.deepEqual(pkt.targetFiles, ["a.js", "b.js"]);
  assert.equal(pkt.decisions.length, 6);

  const manyDiff = Array.from({ length: 20 }, (_, i) => `+line ${i}`).join("\n");
  const res = summarizeWorkerResult({
    status: "done",
    changedFiles: ["a.js", "a.js"],
    diff: manyDiff,
    verifyExitCode: 0,
  });
  assert.deepEqual(res.changedFiles, ["a.js"]);
  assert.equal(res.diffSummary.split("\n").length, 10);
});

test("fail-fast breaker trips on 2 consecutive identical failures and sleep guard cleans up", () => {
  const breaker = createFailFastBreaker(2);
  assert.equal(breaker.recordFailure("npm test").tripped, false);
  assert.equal(breaker.recordFailure("npm test").tripped, true);
  assert.equal(breaker.recordFailure("tsc").tripped, false);
  breaker.reset();
  assert.equal(breaker.recordFailure("tsc").tripped, false);

  let killed = false;
  let spawnedCmd = "";
  const release = acquireSleepGuard({
    platform: "darwin",
    spawnImpl: (cmd) => {
      spawnedCmd = cmd;
      return { on() {}, unref() {}, kill() { killed = true; } };
    },
  });
  assert.equal(spawnedCmd, "caffeinate");
  release();
  assert.equal(killed, true);
});

test("isNetworkError classifies transient failures and rejects auth/abort errors", () => {
  assert.equal(isNetworkError(Object.assign(Error("read ECONNRESET"), { code: "ECONNRESET" })), true);
  assert.equal(isNetworkError(Error("fetch failed")), true);
  assert.equal(isNetworkError(Error("HTTP 503 Service Unavailable")), true);
  assert.equal(isNetworkError(Error("401 Unauthorized")), false);
  assert.equal(isNetworkError(Object.assign(Error("aborted"), { name: "AbortError" })), false);
});

test("runWorkflow retries transient network drops and restores prompt when exhausted", async () => {
  const baseArgs = (execute, signal = new AbortController().signal) => ({
    q: "Fix login bug",
    files: [],
    session: { turns: [], native: {} },
    steps: [{ a: "codex", model: "", role: "chat" }],
    signal,
    mode: "off",
    work: () => {},
    stream: () => {},
    shared: "",
    skill: "",
    rtk: false,
    guard: { custom: [] },
    onTurn: () => {},
    access: "plan",
    execute,
    available: ["codex"],
    onNotice: () => {},
  });

  // Fails with 401 -> no retry
  let authCalls = 0;
  await assert.rejects(
    runWorkflow(
      baseArgs(async () => {
        authCalls++;
        throw Error("401 Unauthorized");
      }),
    ),
    /401/,
  );
  assert.equal(authCalls, 1);

  // Fails 4 times with ECONNRESET -> NETWORK_EXHAUSTED + restorePrompt
  let dropCalls = 0;
  await assert.rejects(
    runWorkflow(
      baseArgs(async () => {
        dropCalls++;
        throw Error("read ECONNRESET");
      }),
    ),
    (err) => err.code === "NETWORK_EXHAUSTED" && err.restorePrompt === "Fix login bug",
  );
  assert.equal(dropCalls, 4);
});
