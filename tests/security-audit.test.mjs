import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { probeEndpoint } from "../src/core/diagnostics.mjs";
import { setProfileSecret, getProfileSecret, deleteProfileSecret } from "../src/core/keychain.mjs";
import { saveStageCheckpoint, loadStageCheckpoint } from "../src/core/run-guard.mjs";

test("probeEndpoint rejects remote http:// and sets redirect: error", async () => {
  const plainHttp = await probeEndpoint({
    baseUrl: "http://example.com/v1",
    apiKey: "sk-secret",
    fetchImpl: async () => {
      throw Error("should not be called");
    },
  });
  assert.equal(plainHttp.ok, false);
  assert.equal(plainHttp.kind, "routing");

  let seenRedirect = "";
  const ok = await probeEndpoint({
    baseUrl: "https://example.com/v1",
    apiKey: "sk-secret",
    fetchImpl: async (_url, opts) => {
      seenRedirect = opts.redirect;
      return new Response(JSON.stringify({ data: [{ id: "m1" }] }), { status: 200 });
    },
  });
  assert.equal(ok.ok, true);
  assert.equal(seenRedirect, "error");
});

test("keychain rejects invalid profile names and control chars in secrets", () => {
  assert.throws(() => setProfileSecret("../evil", "sk-123", () => {}), /Profile name/);
  assert.throws(() => getProfileSecret("bad name", () => {}), /Profile name/);
  assert.throws(() => deleteProfileSecret("a/b", () => {}), /Profile name/);
  assert.throws(() => setProfileSecret("valid", "sk-123\n--inject", () => {}), /invalid characters/);
});

test("saveStageCheckpoint redacts secrets and blocks symlink overwrites", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "tria-sec-"));
  const target = path.join(dir, "victim.txt");
  try {
    fs.writeFileSync(target, "original");
    saveStageCheckpoint(dir, {
      runId: "r1",
      stageIndex: 1,
      totalStages: 2,
      summary: "Used key sk-proj-1234567890abcdefghijklmnop",
    });
    const cp = loadStageCheckpoint(dir);
    assert.ok(!cp.summary.includes("sk-proj-1234567890abcdefghijklmnop"));

    const cpPath = path.join(dir, ".tria", "run-checkpoint.json");
    fs.unlinkSync(cpPath);
    fs.symlinkSync(target, cpPath);
    assert.throws(() => saveStageCheckpoint(dir, { runId: "r2", stageIndex: 2 }), /symbolic link/);
    assert.equal(fs.readFileSync(target, "utf8"), "original");
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
