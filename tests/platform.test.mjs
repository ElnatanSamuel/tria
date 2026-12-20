import "./test-sandbox.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { execFileSync } from "node:child_process";
import { PassThrough } from "node:stream";
import { EventEmitter } from "node:events";
import { windowsCommand, execTool } from "../src/core/process.mjs";
import { desktopPaste } from "../src/core/desktop.mjs";
import { captureArgs, captureStream } from "../src/ui/recorder.mjs";
import { runParallel } from "../src/core/parallel.mjs";
import { taskPaths } from "../src/ui/parallel.mjs";
import { openProject } from "../src/core/store.mjs";

test("Windows resolves native executables and npm JS entries without invoking a shell", async () => {
  const dir = path.resolve("tools with spaces");
  const pkg = path.join(dir, "node_modules", "@openai", "codex");
  fs.mkdirSync(pkg, { recursive: true });
  fs.writeFileSync(path.join(dir, "codex.cmd"), "exit 99");
  fs.writeFileSync(
    path.join(pkg, "package.json"),
    JSON.stringify({ bin: { codex: "cli.js" } }),
  );
  const js = path.join(pkg, "cli.js");
  fs.writeFileSync(js, "process.stdout.write(process.argv[2])");
  assert.deepEqual(windowsCommand("codex", [dir]), [process.execPath, [js]]);
  const arg = 'tabs & spaces "quoted" %PATH% | test';
  const prev = process.env.PATH;
  try {
    process.env.PATH = dir + path.delimiter + prev;
    const { stdout } =
      process.platform === "win32"
        ? await execTool("codex", [arg])
        : await execTool(process.execPath, [js, arg]);
    assert.equal(stdout, arg);
  } finally {
    process.env.PATH = prev;
  }
  const exe = path.join(dir, "codex.exe");
  fs.writeFileSync(exe, "");
  assert.deepEqual(windowsCommand("codex", [dir]), [exe, []]);
  assert.equal(windowsCommand("missing", [dir]), undefined);
});
test("clipboard distinguishes PNG and Unicode text", () => {
  const image = Buffer.from("89504e470d0a1a0a", "hex");
  assert.equal(
    desktopPaste(false, () => image),
    image,
  );
  assert.equal(
    desktopPaste(true, () => Buffer.from("ሰላም")),
    "ሰላም",
  );
  assert.throws(() => desktopPaste(false, () => Buffer.from("text")));
});
test("DirectShow, Pulse and ALSA use mono 16 kHz audio", () => {
  assert.ok(
    captureArgs(
      "win32",
      null,
      '[dshow] "Camera" (video)\n[dshow] "Mic & headset" (audio)',
    ).includes("audio=Mic & headset"),
  );
  assert.throws(() => captureArgs("win32"), /microphone/);
  assert.ok(captureArgs("linux").includes("pulse"));
  assert.ok(captureArgs("linux", "alsa:hw:1").includes("hw:1"));
  assert.deepEqual(captureArgs("linux").slice(-7), [
    "-ac",
    "1",
    "-ar",
    "16000",
    "-f",
    "s16le",
    "pipe:1",
  ]);
});
test("portable recorder handles split samples, finish and cancellation", async () => {
  for (const cancel of [false, true]) {
    const child = Object.assign(new EventEmitter(), {
      stdout: new PassThrough(),
      stderr: new PassThrough(),
      stdin: new PassThrough(),
      exitCode: null,
      kill() {
        this.emit("close", null);
      },
    });
    const chunks = [],
      levels = [];
    const recording = captureStream(
      { language: "am" },
      () => {},
      (f) => levels.push(f.level),
      child,
      () => ({
        push: (b) => chunks.push(b),
        meter: () => {},
        finish: async () => "ሰላም",
        stop: async () => {},
      }),
    );
    child.stdout.write(Buffer.from([1]));
    child.stdout.write(Buffer.from([64, 2, 32]));
    if (cancel) recording.cancel();
    else {
      recording.finish();
      child.emit("close", 0);
    }
    assert.equal(await recording.result, cancel ? "" : "ሰላም");
    assert.deepEqual(Buffer.concat(chunks), Buffer.from([1, 64, 2, 32]));
    assert.ok(levels.includes(1));
  }
});
test("built CLI round trips workflows from a project with spaces", () => {
  const project = path.resolve("app with spaces");
  fs.mkdirSync(project);
  const cli = fileURLToPath(new URL("../dist/ui/tria.mjs", import.meta.url));
  const run = (...args) =>
    execFileSync(process.execPath, [cli, "workflow", ...args], {
      cwd: project,
      encoding: "utf8",
    });
  fs.writeFileSync(
    path.join(project, "flow.json"),
    JSON.stringify({
      name: "platform-check",
      steps: [{ a: "codex", write: false, instruction: "review" }],
    }),
  );
  assert.match(run("import", "flow.json"), /Imported/);
  assert.equal(
    JSON.parse(run("export", "platform-check")).name,
    "platform-check",
  );
  const { db, save } = openProject();
  db.lastAgent = "codex";
  save();
  assert.equal(openProject().db.lastAgent, "codex");
});
test("portable Git worktrees exchange dependent patches", async () => {
  assert.deepEqual(taskPaths("Edit src\\main.js"), ["src/main.js"]);
  const cwd = path.resolve("git project");
  fs.mkdirSync(cwd);
  const git = (...args) => execFileSync("git", args, { cwd });
  git("init", "-q");
  git("config", "core.autocrlf", "false");
  fs.writeFileSync(path.join(cwd, "app.txt"), "initial\n");
  git("add", ".");
  git(
    "-c",
    "user.name=Test",
    "-c",
    "user.email=test@example.org",
    "commit",
    "-qm",
    "init",
  );
  const team = Object.fromEntries(
    ["one", "two"].map((task) => [
      task,
      { task, paths: ["app.txt"], write: true, a: "codex" },
    ]),
  );
  const result = await runParallel({
    task: "edit",
    cwd,
    agents: Object.keys(team),
    team,
    access: "edits",
    signal: new AbortController().signal,
    execute: async (a, m, p, f, sig, st, r, opts) => {
      const file = path.join(opts.cwd, "app.txt");
      if (p.startsWith("two"))
        assert.equal(fs.readFileSync(file, "utf8"), "one\n");
      fs.writeFileSync(file, p.split("\n")[0] + "\n");
      return { text: "done" };
    },
  });
  assert.deepEqual(result.failed, []);
  for (const item of result.ok) result.apply(item.diff);
  assert.equal(fs.readFileSync(path.join(cwd, "app.txt"), "utf8"), "two\n");
});

test("provider discovery and a real subprocess JSON-RPC handshake on each OS", async () => {
  const { account } = await import("../src/agents/account.mjs");
  const { detect } = await import("../src/agents/providers.mjs");
  const dir = path.resolve("fake provider");
  const pkg = path.join(dir, "node_modules", "@openai", "codex");
  fs.mkdirSync(pkg, { recursive: true });
  const script =
    '#!/usr/bin/env node\nrequire("node:readline").createInterface({input:process.stdin}).on("line",line=>{const {id,method}=JSON.parse(line);if(id)console.log(JSON.stringify({id,result:{method}}))});';
  fs.writeFileSync(path.join(dir, "codex"), script, { mode: 0o755 });
  fs.writeFileSync(path.join(dir, "codex.cmd"), "exit 1");
  fs.writeFileSync(
    path.join(pkg, "package.json"),
    JSON.stringify({ bin: { codex: "cli.cjs" } }),
  );
  fs.writeFileSync(path.join(pkg, "cli.cjs"), script);
  const old = process.env.PATH;
  try {
    process.env.PATH = dir + path.delimiter + old;
    assert.ok(detect("codex", dir));
    assert.deepEqual(await account("model/list"), { method: "model/list" });
  } finally {
    process.env.PATH = old;
  }
});
