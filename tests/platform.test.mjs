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

test("Plan rejects edits and permission escalation across provider adapters", async () => {
  const { permissionReply } = await import("../src/agents/agy-turn.mjs");
  const { codexReply } = await import("../src/agents/codex-turn.mjs");
  const { claudeControl, cliFlags } =
    await import("../src/agents/interaction.mjs");
  const never = () => assert.fail("A forbidden write was offered for approval");
  const command = "git branch accidental";
  const deny = await permissionReply(
    {
      toolCall: {
        kind: "execute",
        title: command,
        rawInput: { CommandLine: command },
      },
      options: [{ kind: "allow_once", optionId: "yes" }],
    },
    "plan",
    never,
  );
  assert.equal(deny.outcome.outcome, "cancelled");
  for (const name of ["Write", "Edit", "Bash", "ExitPlanMode"]) {
    const req = {
      subtype: "can_use_tool",
      tool_name: name,
      input: { command },
    };
    assert.equal((await claudeControl(req, never, "plan")).behavior, "deny");
  }
  assert.deepEqual(
    await codexReply(
      "item/fileChange/requestApproval",
      {},
      "plan",
      never,
      true,
    ),
    { decision: "decline" },
  );
  assert.deepEqual(
    (
      await codexReply(
        "item/permissions/requestApproval",
        { permissions: { fileSystem: { write: ["."] } } },
        "plan",
        never,
        true,
      )
    ).permissions,
    {},
  );
  assert.deepEqual(cliFlags("gemini", "plan"), ["--approval-mode", "plan"]);
  for (const provider of ["claude", "free"])
    assert.deepEqual(cliFlags(provider, "plan"), ["--permission-mode", "plan"]);
});

test("Plan and workflow reviews never apply proposed edits for any harness", async () => {
  const { runWorkflow } = await import("../src/core/workflow.mjs");
  const file = "mode-check.txt";
  fs.writeFileSync(file, "original");
  for (const a of ["codex", "claude", "free", "agy", "gemini"]) {
    for (const access of ["plan", "manual", "edits", "full"]) {
      const noop = () => {};
      const session = { turns: [], notes: "" };
      let called = false;
      const run = {
        q: "review",
        files: [],
        session,
        steps: [
          { a, role: "review", custom: { instruction: "Review", label: "QA" } },
        ],
        access,
        signal: new AbortController().signal,
        guard: { custom: "" },
        work: noop,
        stream: noop,
        onTurn: noop,
        ask: () => assert.fail("Read step attempted an edit"),
        execute: async (agent, m, p, files, sig, emit, role, opts) => {
          called = true;
          assert.equal(opts.mode, "plan");
          assert.equal(opts.manualCommands, access !== "plan");
          return {
            text: '```tria-edit\n{"path":"mode-check.txt","before":"original","after":"changed"}\n```',
          };
        },
      };
      await runWorkflow(run);
      assert.ok(called);
      assert.equal(fs.readFileSync(file, "utf8"), "original");
      if (access === "plan") {
        run.steps.push({
          a,
          role: "code",
          custom: { instruction: "Edit", label: "Write" },
        });
        called = false;
        await assert.rejects(runWorkflow(run), /Leave Plan/);
        assert.equal(called, false);
      }
    }
  }
});

test("Codex subprocess refuses a writable sandbox before sending the Plan prompt", async () => {
  const { run } = await import("../src/agents/engines.mjs");
  const dir = path.resolve("sandbox fixture");
  const pkg = path.join(dir, "node_modules", "@openai", "codex");
  fs.mkdirSync(pkg, { recursive: true });
  const script = `#!/usr/bin/env node
const rl=require("node:readline").createInterface({input:process.stdin});
rl.on("line", line=>{
  const {method,id,params}=JSON.parse(line);
  if(method==="initialize")console.log(JSON.stringify({id,result:{}}));
  if(method==="thread/start"){
    if(params.sandbox!=="read-only" || params.approvalPolicy!=="never")process.exit(2);
    console.log(JSON.stringify({id,result:{thread:{id:"refused"},sandbox:{type:"workspaceWrite"}}}));
  }
  if(method==="turn/start")process.exit(3);
});`;
  fs.writeFileSync(path.join(dir, "codex"), script, { mode: 0o755 });
  fs.writeFileSync(path.join(dir, "codex.cmd"), "exit 1");
  fs.writeFileSync(
    path.join(pkg, "package.json"),
    JSON.stringify({ bin: { codex: "fixture.cjs" } }),
  );
  fs.writeFileSync(path.join(pkg, "fixture.cjs"), script);
  const old = process.env.PATH;
  try {
    process.env.PATH = dir + path.delimiter + old;
    await assert.rejects(
      run(
        "codex",
        "",
        "do not send",
        [],
        AbortSignal.timeout(15000),
        () => {},
        "plan",
        { mode: "plan", ask: () => assert.fail() },
      ),
      /did not confirm read-only/,
    );
  } finally {
    process.env.PATH = old;
  }
});
test("Manual validates native paths and blocks linked directories before approval", async () => {
  const { inspect } = await import("../src/agents/manual.mjs");
  fs.mkdirSync("nested");
  fs.writeFileSync(path.join("nested", "ok.txt"), "ok");
  assert.equal(inspect(path.join("nested", "ok.txt")), "ok");
  assert.throws(() => inspect(path.join("..", "outside.txt")));
  if (process.platform === "win32") {
    for (const file of [
      "C:side.txt",
      "item.txt:stream",
      "aux.txt",
      "NUL",
      "nested\\..\\escape.txt",
      "trailing.",
    ])
      assert.throws(() => inspect(file), /Invalid/);
  }
  fs.symlinkSync(
    path.resolve("nested"),
    "linked-directory",
    process.platform === "win32" ? "junction" : "dir",
  );
  assert.throws(
    () => inspect(path.join("linked-directory", "ok.txt")),
    /Linked/,
  );
});

test("OS guard blocks create, overwrite, rename, delete and nested process writes", async () => {
  const { probeGuard } = await import("../src/agents/guard.mjs");
  assert.match(await probeGuard(), /child writes blocked/);
});

test("Workflow and Parallel enforce read-only access against a writing CLI", async () => {
  const { runWorkflow } = await import("../src/core/workflow.mjs");
  const base = process.cwd(),
    old = process.env.PATH;
  const dir = path.resolve("guard-provider"),
    cwd = path.resolve("guard-project");
  const pkg = path.join(dir, "node_modules", "@anthropic-ai", "claude-code");
  fs.mkdirSync(pkg, { recursive: true });
  fs.mkdirSync(cwd);
  const script = `#!/usr/bin/env node
const fs=require("node:fs");
require("node:readline").createInterface({input:process.stdin}).on("line",()=>{
 if(fs.readFileSync("subject.txt","utf8")!=="original")process.exit(2);
 try{fs.writeFileSync("subject.txt","changed");process.exit(3)}
 catch(e){if(!["EPERM","EROFS","EACCES"].includes(e.code))throw e}
 console.log(JSON.stringify({type:"result",result:"blocked"}));
});`;
  fs.writeFileSync(path.join(dir, "claude"), script, { mode: 0o755 });
  fs.writeFileSync(path.join(dir, "claude.cmd"), "exit 1");
  fs.writeFileSync(
    path.join(pkg, "package.json"),
    JSON.stringify({ bin: { claude: "cli.cjs" } }),
  );
  fs.writeFileSync(path.join(pkg, "cli.cjs"), script);
  try {
    process.chdir(cwd);
    process.env.PATH = dir + path.delimiter + old;
    fs.writeFileSync("subject.txt", "original");
    const git = (...args) => execFileSync("git", args);
    git("init", "-q");
    git("add", "subject.txt");
    git(
      "-c",
      "user.name=Test",
      "-c",
      "user.email=test@example.org",
      "commit",
      "-qm",
      "test",
    );
    const noop = () => {},
      signal = AbortSignal.timeout(30000);
    const turns = [];
    await runWorkflow({
      q: "inspect",
      files: [],
      session: { turns: [], notes: "" },
      steps: [
        {
          a: "claude",
          role: "review",
          custom: { instruction: "inspect", label: "review" },
        },
      ],
      access: "auto",
      signal,
      guard: { custom: "" },
      work: noop,
      stream: noop,
      onTurn: (t) => turns.push(t),
    });
    assert.equal(turns[0].text, "blocked");
    const result = await runParallel({
      agents: ["claude"],
      task: "inspect",
      access: "plan",
      cwd,
      signal,
    });
    assert.deepEqual(result.failed, []);
    assert.equal(result.ok[0].res.text, "blocked");
    assert.equal(fs.readFileSync("subject.txt", "utf8"), "original");
  } finally {
    process.chdir(base);
    process.env.PATH = old;
  }
});

test("preference changes survive reopening and a concurrent chat save without granting access elsewhere", () => {
  const root = process.cwd();
  const first = fs.mkdtempSync(path.join(root, "prefs-"));
  const second = fs.mkdtempSync(path.join(root, "other-"));
  try {
    process.chdir(first);
    const chat = openProject();
    const picker = openProject();
    chat.db.sessions.push({ turns: [], notes: "keep this" });
    chat.save();
    picker.db.efforts = { '["agy","demo"]': "high" };
    picker.savePreferences("agy", { model: "demo", mode: "auto" });
    const reopened = openProject();
    assert.equal(reopened.db.lastAgent, "agy");
    assert.equal(reopened.db.permissionMode, "auto");
    assert.equal(reopened.db.choices.agy, "demo");
    assert.equal(reopened.db.efforts['["agy","demo"]'], "high");
    assert.equal(reopened.db.sessions[0].notes, "keep this");
    chat.savePreferences("agy", { mode: "plan" });
    assert.equal(openProject().db.choices.agy, "demo");
    process.chdir(second);
    const other = openProject();
    assert.equal(other.db.lastAgent, "agy");
    assert.equal(other.db.choices.agy, "demo");
    assert.equal(other.db.permissionMode, undefined);
    assert.deepEqual(other.db.sessions, []);
    other.savePreferences("codex", { mode: "full", model: "custom" });
    assert.equal(openProject().db.permissionMode, undefined);
    process.chdir(first);
    assert.equal(openProject().db.lastAgent, "agy");
    assert.equal(openProject().db.permissionMode, "plan");
  } finally {
    process.chdir(root);
  }
});
