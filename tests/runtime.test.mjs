import "./test-sandbox.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { launch, watchChanges } from "../src/agents/activity.mjs";
import { beginChanges, sessionFiles } from "../src/core/changes.mjs";

test("macOS provider runtime exceptions are narrow and read-only", () => {
  const home = fs.realpathSync(os.homedir());
  const root = path.join(home, "workspace");
  const files = [
    ".gemini/antigravity-cli/installation_id",
    ".gemini/antigravity-unified-session",
    ".gemini/installation_id",
    ".gemini/oauth_creds.json",
    ".gemini/antigravity-cli/settings.json",
    ".ssh/private",
    ".aws/credentials",
    ".codex/auth.json",
    ".claude/.credentials.json",
    ".tria-cli/settings",
    "workspace/.env",
    "workspace/source",
  ].map((name) => path.join(home, name));
  for (const file of files) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, "fixture");
  }
  for (const provider of ["agy", "gemini", "claude", "codex"]) {
    const [cmd, args] = launch(provider, ["acp"], "plan", "darwin", root);
    assert.equal(
      args[1].includes(JSON.stringify(files[0])),
      provider === "agy",
    );
    assert.equal(
      args[1].includes(JSON.stringify(files[2])),
      provider === "gemini",
    );
    if (process.platform !== "darwin") continue;
    const result = spawnSync(
      cmd,
      [
        ...args.slice(0, 2),
        process.execPath,
        "-e",
        `
      const fs = require("node:fs"), assert = require("node:assert/strict");
      const [provider, ...files] = process.argv.slice(1);
      const denied = fn => assert.throws(fn, e => ["EPERM","EACCES"].includes(e.code));
      for (const [i, file] of files.entries()) {
        if (i === 11 || (i === 0 && provider === "agy") || (i === 2 && provider === "gemini"))
          assert.equal(fs.readFileSync(file,"utf8"),"fixture");
        else assert.throws(() => fs.readFileSync(file),e => ["EPERM","EACCES"].includes(e.code),file);
        denied(() => fs.appendFileSync(file, "changed"));
      }
      if (provider === "agy") assert.ok(fs.statSync(files[1]).isFile());
      denied(() => fs.writeFileSync("new-file","changed"));
    `,
        provider,
        ...files,
      ],
      { cwd: root, encoding: "utf8", timeout: 10000 },
    );
    assert.equal(result.status, 0, provider + " " + result.stderr);
  }
  if (process.platform === "win32") return;
  fs.unlinkSync(files[0]);
  fs.symlinkSync(files[5], files[0]);
  assert.ok(
    !launch("agy", ["acp"], "plan", "darwin", root)[1][1].includes(
      "antigravity-cli/installation_id",
    ),
  );
});

test("Batched change tracking yields to input and keeps the final edits", async () => {
  const cwd = process.cwd();
  const root = fs.mkdtempSync(path.join(cwd, "scan-"));
  process.chdir(root);
  try {
    for (let i = 0; i < 1000; i++) fs.writeFileSync("f" + i, "before");
    const session = {};
    let ticks = 0;
    const timer = setInterval(() => ticks++, 1);
    try {
      const finish = await beginChanges(session, "large", {
        cooperative: true,
      });
      const changes = [];
      const stop = await watchChanges((ev) => changes.push(ev), {
        cooperative: true,
      });
      for (let i = 0; i < 60; i++) stop.flush();
      fs.writeFileSync("f9", "after");
      fs.writeFileSync("new-file", "new");
      stop();
      await finish();
      assert.ok(ticks > 0);
      assert.deepEqual(changes.map((c) => c.detail).sort(), ["f9", "new-file"]);
      assert.deepEqual(
        sessionFiles(session)
          .map((f) => f.path)
          .sort(),
        ["f9", "new-file"],
      );
    } finally {
      clearInterval(timer);
    }
  } finally {
    process.chdir(cwd);
  }
});

test("native context reuse refreshes changed rules and restores a missing ACP session once", async () => {
  const { runWorkflow } = await import("../src/core/workflow.mjs");
  const { advice } = await import("../src/core/diagnostics.mjs");
  const session = { turns: [], notes: "Pinned constraint" };
  const seen = [];
  const noop = () => {};
  const missing = Object.assign(Error("Session not found: expired"), {
    code: "AGY_SESSION_MISSING",
  });
  assert.doesNotMatch(advice(missing), /PATH/);
  let expire = false;
  const params = {
    session,
    q: "Check status",
    files: [],
    steps: [{ role: "chat", a: "agy" }],
    signal: new AbortController().signal,
    shared: "Project rule ".repeat(1000),
    guard: { custom: "private/" },
    work: noop,
    stream: noop,
    onTurn: (t) => session.turns.push(t),
    execute: async (a, m, prompt, files, signal, stream, role, opts) => {
      seen.push({ prompt, id: opts.id });
      assert.equal(opts.mode, "plan");
      assert.match(prompt, /Manual approval mode/);
      assert.match(prompt, /private\//);
      if (expire && opts.id) throw missing;
      return { nativeId: expire ? "fresh" : "old", text: "previous reply" };
    },
  };
  await runWorkflow(params);
  await runWorkflow(params);
  assert.ok(
    seen[0].prompt.length - seen[1].prompt.length >= params.shared.length,
  );
  assert.doesNotMatch(seen[1].prompt, /Pinned constraint/);
  params.shared = "Updated rules";
  await runWorkflow(params);
  assert.match(seen[2].prompt, /Updated rules/);
  expire = true;
  await runWorkflow(params);
  assert.deepEqual(
    seen.map((x) => x.id),
    [undefined, "old", "old", "old", undefined],
  );
  assert.match(seen[4].prompt, /previous reply/);
  assert.match(seen[4].prompt, /Updated rules/);
  assert.match(seen[4].prompt, /Pinned constraint/);
  assert.equal(Object.values(session.native)[0].id, "fresh");
  params.execute = async () => {
    throw Error("Session not found: after prompt");
  };
  await assert.rejects(runWorkflow(params), /after prompt/);
  assert.equal(Object.values(session.native)[0].id, "fresh");
});

test("handoffs compress passing logs and duplicates while retaining failing evidence", async () => {
  const { handoff } = await import("../src/core/handoff.mjs");
  const log =
    Array.from(
      { length: 200 },
      (_, i) => "ok " + (i + 1) + " - test " + i + "\n",
    ).join("") + "not ok 201 - broken route\n# fail 1\n";
  const rows = [
    { step: "test", output: log },
    { step: "retry", output: log },
  ];
  const text = handoff(rows, "verify", 12000, true);
  assert.match(text, /200 passing tests/);
  assert.match(text, /not ok 201/);
  assert.match(text, /Same output as entry 1/);
  assert.equal(JSON.parse(text).length, 2);
  const big =
    "prefix\n" +
    "a".repeat(8000) +
    "\nError: broken route\n" +
    "b".repeat(8000) +
    "\nend";
  const short = handoff([["check", big]], "route", 2200);
  assert.ok(short.length <= 2200);
  assert.match(JSON.parse(short)[0][1], /prefix.*broken route.*end/s);
});

test("prompt dashboard compares measured bytes only", async () => {
  const { promptSavings } = await import("../src/core/usage.mjs");
  const turns = [
    {},
    { promptSize: { request: 50, added: 50, baseline: 200 } },
    { promptSize: { request: 95, added: 5, baseline: 120 } },
  ];
  assert.deepEqual(promptSavings(turns), {
    count: 2,
    sent: 200,
    baseline: 320,
    saved: 120,
    percent: 37.5,
  });
});

test("incremental index reuses unchanged bytes and invalidates edits, exclusions and new paths", async () => {
  const { tree } = await import("../src/core/project.mjs");
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "tria-index-"));
  const old = process.cwd(),
    read = fs.readFileSync;
  let reads = 0;
  try {
    process.chdir(root);
    fs.writeFileSync("watch.txt", "old");
    fs.readFileSync = function (file, ...args) {
      if (String(file).endsWith("watch.txt")) reads++;
      return read.call(this, file, ...args);
    };
    const changes = [];
    watchChanges((x) => changes.push(x), { snapshot: true })();
    const finish = watchChanges((x) => changes.push(x), { snapshot: true });
    assert.equal(reads, 1);
    fs.writeFileSync("watch.txt", "new");
    fs.writeFileSync("route.js", "new file");
    finish();
    assert.equal(changes.find((x) => x.detail === "watch.txt").after, "new");
    assert.match(tree("route"), /^\.\n├─ route.js/);
    fs.writeFileSync(".triaignore", "watch.txt\n");
    assert.doesNotMatch(tree(), /watch.txt/);
    fs.unlinkSync("route.js");
    assert.doesNotMatch(tree(), /route.js/);
  } finally {
    fs.readFileSync = read;
    process.chdir(old);
    fs.rmSync(root, { recursive: true, force: true });
  }
});

if (process.platform === "darwin") {
  test("macOS clipboard handles missing PNG, TIFF conversion, text and empty pasteboards", async () => {
    const { paste, discard } = await import("../src/core/media.mjs");
    const { runInNewContext } = await import("node:vm");
    // Missing Objective-C objects are truthy wrappers with no length or methods.
    const nil = {};
    let format = "public.tiff";
    const png = { length: 8, writeToFileAtomically(file) {
      fs.writeFileSync(file, Buffer.from("89504e470d0a1a0a", "hex"));
      return true;
    }};
    const pb = {
      propertyListForType: () => nil,
      stringForType: type => type === format ? "sample" : nil,
      dataForType: type => type === format ? png : nil,
    };
    const run = (_, args) => runInNewContext(args[3] + "\nrun(input)", {
      input:args.slice(4), ObjC:{import(){},unwrap:x=>x},
      $:{NSPasteboard:{generalPasteboard:pb},
        NSImage:{alloc:{initWithPasteboard:()=>({isValid:format==="public.tiff",TIFFRepresentation:png})}},
        NSBitmapImageRep:{imageRepWithData:()=>({representationUsingTypeProperties:()=>png})},
        NSDictionary:{}}
    });
    for (format of ["public.png","public.tiff"]) {
      const item = paste(false,run);
      assert.equal(item.type,"image/png");
      discard([item]);
    }
    format="public.utf8-plain-text";
    assert.equal(paste(true,run),"sample");
    format="";
    assert.throws(()=>paste(false,run),/Copy an image/);
  });
}
