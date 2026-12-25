import "./test-sandbox.mjs";
import test from "node:test";
import { fixtureProgram } from "./fixture.mjs";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { runWorkflow, isLimitError } from "../src/core/workflow.mjs";
import { run } from "../src/agents/engines.mjs";
import {
  questions,
  claudeControl,
  cliFlags,
  effective,
  codexPolicy,
  scopedApproval,
} from "../src/agents/interaction.mjs";
import { createPermissionGuard } from "../src/agents/permissions.mjs";
import { codexReply } from "../src/agents/codex-turn.mjs";
const noop = () => {};
const options = [{ label: "Red" }, { label: "Blue" }];
const batch = [
  { question: "Color?", id: "c", options, isOther: true },
  { question: "Notes?", id: "n", options: null },
];
function answers(...list) {
  return async () => list.shift();
}
test("Codex maps a batch to the original IDs including custom answers", async () => {
  assert.deepEqual(
    await codexReply(
      "item/tool/requestUserInput",
      { questions: batch },
      "manual",
      answers(2, "Green", "Check contrast"),
    ),
    {
      answers: {
        c: { answers: ["Green"] },
        n: { answers: ["Check contrast"] },
      },
    },
  );
});
test("Claude combines multi-select and free form in a single response", async () => {
  const r = await claudeControl(
    {
      subtype: "can_use_tool",
      tool_name: "AskUserQuestion",
      input: { questions: [{ ...batch[0], multiSelect: true }, batch[1]] },
    },
    answers(0, 1, 3, "Hi"),
    "manual",
  );
  assert.deepEqual(r.updatedInput.answers, {
    "Color?": "Red, Blue",
    "Notes?": "Hi",
  });
});
test("no secret input, no elevation during plan and no unsupported modes", async () => {
  await assert.rejects(questions([{ isSecret: true }], noop));
  assert.deepEqual(
    await codexReply(
      "item/commandExecution/requestApproval",
      {},
      "plan",
      answers(1),
    ),
    { decision: "decline" },
  );
  assert.equal(codexPolicy("plan").sandbox, "read-only");
  assert.throws(() => effective("gemini", "code", "auto"));
  assert.equal(effective("agy", "plan", "manual"), "plan");
  assert.equal(effective("codex", "review", "full"), "plan");
  assert.deepEqual(cliFlags("agy", "manual", "thread"), [
    "--conversation",
    "thread",
  ]);
  assert.deepEqual(cliFlags("agy", "edits", "thread"), [
    "--conversation",
    "thread",
    "--mode",
    "accept-edits",
  ]);
  assert.deepEqual(cliFlags("agy", "auto"), ["--mode", "auto"]);
  assert.deepEqual(cliFlags("agy", "plan"), ["--mode", "plan"]);
  assert.deepEqual(cliFlags("agy", "full"), ["--dangerously-skip-permissions"]);
});
const stage = (role) => ({ role, a: "codex", model: "demo" });
function fixture() {
  const session = { turns: [], notes: "" };
  return {
    q: "task",
    files: [],
    steps: ["plan", "code", "review"].map(stage),
    signal: new AbortController().signal,
    session,
    work: noop,
    stream: noop,
    guard: { custom: "" },
    onTurn: (t) => session.turns.push(t),
    execute: async () => ({ text: "example", nativeId: "123" }),
  };
}
test("rejecting or cancelling a plan stops implementation", async () => {
  for (const decision of ["reject", "hold"]) {
    const f = fixture();
    assert.equal(
      await runWorkflow({ ...f, checkpoint: async () => decision }),
      false,
    );
    assert.deepEqual(
      f.session.turns.map((t) => t.role),
      ["plan"],
    );
  }
});
test("approval gates execution and provider threads are isolated by role", async () => {
  const f = fixture(),
    seen = [];
  f.execute = async (a, m, p, files, signal, stream, role, { id }) => {
    seen.push([role, id]);
    return { text: "result", nativeId: role + "-id" };
  };
  f.checkpoint = async () => "approve";
  await runWorkflow(f);
  await runWorkflow(f);
  assert.deepEqual(seen.slice(3), [
    ["plan", "plan-id"],
    ["code", "code-id"],
    ["review", "review-id"],
  ]);
});
test("question cancellation prevents the next workflow stage", async () => {
  const f = fixture();
  f.execute = async () =>
    questions(batch, async () => {
      throw Error("Cancelled");
    });
  await assert.rejects(runWorkflow(f), /Cancelled/);
  assert.equal(f.session.turns.length, 0);
});
test("live stdio handshake with fixture processes", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "tria-rpc-")),
    old = process.env.PATH;
  try {
    process.env.PATH = dir + path.delimiter + old;
    for (const agent of ["codex", "claude"]) {
      fixtureProgram(
        path.join(dir, agent),
        `#!/usr/bin/env node
const rl=require('node:readline').createInterface({input:process.stdin})
function send(x){console.log(JSON.stringify(x))}
rl.on('line',l=>{
const x=JSON.parse(l)
if(x.method==='initialize')send({id:1,result:{}})
if(x.method==='thread/resume'&&x.params.threadId==='known')send({id:2,result:{thread:{id:'known'}}})
if(x.method==='turn/start' && x.params.effort!=='high')throw Error('Missing Codex effort');
if(x.type==='user' && process.argv[process.argv.indexOf('--effort')+1]!=='high')throw Error('Missing Claude effort');
if(x.method==='turn/start')send({id:66,method:'item/tool/requestUserInput',params:{questions:[{id:'q',question:'Name?'}]}})
if(x.id===66&&x.result.answers.q.answers[0]==='Ada'){
send({method:'item/completed',params:{item:{type:'agentMessage',text:'OK'}}})
send({method:'turn/completed',params:{turn:{status:'completed'}}})
}
if(x.type==='user')send({type:'control_request',request_id:'r',request:{subtype:'can_use_tool',tool_name:'AskUserQuestion',input:{questions:[{question:'Name?'}]}}})
if(x.type==='control_response'&&x.response.response.updatedInput.answers['Name?']==='Ada')send({type:'result',result:'OK',session_id:'known'})
})
`,
      );
      const result = await run(
        agent,
        "",
        "test",
        [],
        AbortSignal.timeout(12000),
        noop,
        "chat",
        { mode: "manual", effort: "high", id: "known", ask: answers("Ada") },
      );
      assert.equal(result.text, "OK");
      assert.equal(result.nativeId, "known");
    }
  } finally {
    process.env.PATH = old;
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
  }
});
test("MCP forms require explicit submission and decline secrets", async () => {
  const method = "mcpServer/elicitation/request";
  const p = {
    serverName: "test",
    mode: "form",
    requestedSchema: {
      required: ["ok"],
      properties: { ok: { type: "boolean" } },
    },
  };
  const response = await codexReply(method, p, "manual", answers(1, 1, 1));
  assert.equal(response.content.ok, true);
  assert.equal(
    (await codexReply(method, p, "manual", answers(1, 1, 0))).action,
    "decline",
  );
  p.requestedSchema.properties.password = { type: "string" };
  assert.equal((await codexReply(method, p, "manual", noop)).action, "decline");
});
test("workflow detects rate limits and lets user switch agent or skip stage", async () => {
  assert.equal(isLimitError(Error("429 Too Many Requests")), true);
  assert.equal(isLimitError(Error("Usage limit reached")), true);
  assert.equal(isLimitError(Error("Syntax error in file")), false);

  const f = fixture();
  f.available = ["codex", "claude"];
  f.checkpoint = async () => "approve";
  const notices = [];
  f.onNotice = (title, body) => notices.push([title, body]);
  f.execute = async (a, m, p, files, signal, stream, role) => {
    if (a === "codex" && role === "code")
      throw Error("Rate limit exceeded. Try again later.");
    return { a, text: "done by " + a, nativeId: a + "-" + role };
  };
  const ok = await runWorkflow({
    ...f,
    ask: async (spec) => {
      assert.match(spec.title, /hit a limit/i);
      return 0; // Switch to claude
    },
  });
  assert.equal(ok, true);
  assert.deepEqual(
    f.session.turns.map((t) => [t.role, t.a]),
    [
      ["plan", "codex"],
      ["code", "claude"],
      ["review", "codex"],
    ],
  );
  assert.match(notices[0][0], /Switched code agent/);

  const f2 = fixture();
  f2.available = ["codex"];
  f2.checkpoint = async () => "approve";
  f2.execute = async (a, m, p, files, signal, stream, role) => {
    if (role === "review") throw Error("Quota exceeded");
    return { a, text: "ok", nativeId: role };
  };
  const ok2 = await runWorkflow({
    ...f2,
    ask: async (spec) => spec.items.findIndex((x) => x.startsWith("Skip")),
  });
  assert.equal(ok2, true);
  assert.deepEqual(
    f2.session.turns.map((t) => t.role),
    ["plan", "code"],
  );
});

test("Antigravity streams paths, commands and local edits before the result", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "tria-tools-"));
  const old = process.env.PATH;
  const events = [];
  try {
    fs.writeFileSync("sample.txt", "before\n");
    fixtureProgram(
      path.join(dir, "agy"),
      `#!/usr/bin/env node
const send = (tool_name, args) => console.log(JSON.stringify({
  event:"step_update",step_update:{step_type:"tool_call",tool_name,tool_input:JSON.stringify(args)}
}));
send("read_file",{AbsolutePath:"sample.txt"});
send("run_command",{CommandLine:"pwd"});
send("edit_file",{TargetFile:"sample.txt"});
require("node:fs").writeFileSync("sample.txt","after\\n");
setTimeout(()=>console.log(JSON.stringify({event:"result",result:{response:"OK"}})),400);
`,
    );
    process.env.PATH = dir + path.delimiter + old;
    await run(
      "agy",
      "",
      "test",
      [],
      AbortSignal.timeout(4000),
      (text) => {
        if (text === "OK") events.push("done");
      },
      "chat",
      { mode: "edits", onStep: (step) => events.push(step) },
    );
    assert.deepEqual(
      events.slice(0, 3).map((e) => e.detail),
      ["sample.txt", "$ pwd", "sample.txt"],
    );
    assert.deepEqual(events[3].lines, ["-before", "+after"]);
    assert.equal(events[4], "done");
  } finally {
    process.env.PATH = old;
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
  }
});
test("Antigravity macOS plan keeps the server under the project write guard", async () => {
  const { launch } = await import("../src/agents/activity.mjs");
  const args = cliFlags("agy", "plan");
  const [bin, argv] = launch("agy", args, "plan", "darwin");
  assert.equal(bin, "/usr/bin/sandbox-exec");
  assert.match(argv[1], /\(deny file-write\*\)/);
  assert.match(argv[1], /\(allow file-write\*/);
  assert.match(argv[1], /deny file-write\* /);
  assert.match(argv[1], /deny file-read/);
  assert.deepEqual(argv.slice(2), ["agy", "--no-server", "--mode", "plan"]);
  assert.deepEqual(launch("agy", [], "manual", "darwin"), ["agy", []]);
});

test("Manual gates every edit separately for all routes", async () => {
  for (const a of ["codex", "claude", "free", "gemini", "agy"]) {
    const f = fixture();
    const file = a + "-manual.txt";
    fs.writeFileSync(file, "one two");
    const block = (before, after) =>
      "```tria-edit\n" +
      JSON.stringify({ path: file, before, after }) +
      "\n```";
    f.steps = [{ role: "chat", a, model: "chosen" }];
    f.execute = async (agent, m, p, files, s, stream, role, opts) => {
      assert.equal(opts.mode, "plan");
      assert.match(p, /tria-edit/);
      return { text: block("one", "first") + "\n" + block("two", "second") };
    };
    let asks = 0;
    f.ask = async (spec) => {
      assert.match(spec.details, /^- /m);
      assert.equal(
        fs.readFileSync(file, "utf8"),
        asks ? "first two" : "one two",
      );
      return asks++ === 0 ? 1 : 0;
    };
    const live = [];
    f.onStep = (step) => live.push(step);
    await runWorkflow(f);
    assert.equal(asks, 2);
    assert.equal(fs.readFileSync(file, "utf8"), "first two");
    assert.deepEqual(live[0].lines, ["- one", "+ first"]);
  }
});
test("workflow can use three models from one provider", async () => {
  const { stages } = await import("../src/core/tools.mjs");
  const roles = Object.fromEntries(
    ["plan", "code", "review"].map((role, i) => [
      role,
      { a: "codex", model: "m" + i },
    ]),
  );
  const f = fixture(),
    calls = [];
  f.steps = stages({ roles, choices: {} }, "claude", true);
  f.checkpoint = async () => "approve";
  f.execute = async (a, m) => {
    calls.push([a, m]);
    return { text: "OK" };
  };
  await runWorkflow(f);
  assert.deepEqual(calls, [
    ["codex", "m0"],
    ["codex", "m1"],
    ["codex", "m2"],
  ]);
});
test("editor links encode paths without changing the displayed name", async () => {
  const { fileLink } = await import("../src/ui/links.mjs");
  const old = process.env.TRIA_IDE;
  try {
    process.env.TRIA_IDE = "cursor";
    fs.mkdirSync("path name", { recursive: true });
    fs.writeFileSync("path name/a#b", "fixture");
    const link = fileLink("path name/a#b", "a#b");
    assert.ok(
      link.includes("cursor://file/") &&
        link.includes("path%20name/a%23b") &&
        link.includes("a#b"),
    );
  } finally {
    if (old === undefined) delete process.env.TRIA_IDE;
    else process.env.TRIA_IDE = old;
  }
});

test("Claude, Free, Gemini and Codex emit a named diff before the final response", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "tria-diffs-"));
  const old = process.env.PATH,
    gateway = process.env.ANTHROPIC_BASE_URL;
  try {
    process.env.PATH = dir + path.delimiter + old;
    process.env.ANTHROPIC_BASE_URL = "http://localhost:8765";
    for (const a of ["claude", "free", "gemini", "codex"]) {
      const file = a + ".txt";
      fs.writeFileSync(file, "old\n");
      fixtureProgram(
        path.join(dir, a === "free" ? "claude" : a),
        `#!/usr/bin/env node
const file=${JSON.stringify(file)};
const send=x=>console.log(JSON.stringify(x));
const write=()=>require("node:fs").writeFileSync(file,"new\\n");
const item={id:"edit",type:"fileChange",changes:[{path:file,kind:{type:"update"},diff:"@@ -1 +1 @@\\n-old\\n+new"}]};
if(${a === "codex"}){
  require("node:readline").createInterface({input:process.stdin}).on("line",line=>{
    const o=JSON.parse(line);
    if(o.method==="initialize")send({id:1,result:{}});
    if(o.method==="thread/start")send({id:2,result:{thread:{id:"t"}}});
    if(o.method==="turn/start"){
      send({method:"item/started",params:{item}});
      write();
      send({method:"item/completed",params:{item:{...item,status:"completed"}}});
      send({method:"item/agentMessage/delta",params:{delta:"DONE"}});
      send({method:"turn/completed",params:{turn:{status:"completed"}}});
    }
  });
}else{
  const gem=${a === "gemini"};
  send(gem?{type:"tool_use",tool_name:"replace",parameters:{file_path:file}}:{type:"assistant",message:{content:[{type:"tool_use",name:"Edit",input:{file_path:file}}]}});
  write();
  send(gem?{type:"tool_result"}:{type:"user",message:{content:[{type:"tool_result"}]}});
  if(!gem)send({type:"rate_limit_event",rate_limit_info:{rateLimitType:"five_hour",utilization:0.35,status:"allowed",resetsAt:2000000000}});
  send({type:"result",result:"DONE"});
}
`,
      );
      const events = [];
      const result=await run(
        a,
        "",
        "test",
        [],
        AbortSignal.timeout(5000),
        (text) => {
          if (text.includes("DONE")) events.push("done");
        },
        "chat",
        { mode: "edits", onStep: (s) => events.push(s) },
      );
      if(a==="claude")assert.equal(result.usage.claudeWindow.utilization,0.35);
      if(a==="free")assert.equal(result.usage?.claudeWindow,undefined);
      const index = events.findIndex((s) => s.title === "File changed");
      assert.ok(
        index >= 0 && index < events.indexOf("done"),
        a + JSON.stringify(events),
      );
      assert.equal(events[index].detail, file);
      assert.deepEqual(events[index].lines, ["-old", "+new"]);
    }
  } finally {
    process.env.PATH = old;
    if (gateway === undefined) delete process.env.ANTHROPIC_BASE_URL;
    else process.env.ANTHROPIC_BASE_URL = gateway;
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
  }
});

test("sent attachments and reply file links retain encoded editor destinations", async () => {
  const { userMessage, linkMarkdown } = await import("../src/ui/links.mjs");
  fs.writeFileSync("link example.txt", "example");
  assert.match(
    userMessage({ body: "test", attachments: ["link example.txt"] }, String),
    /link%20example.txt/,
  );
  assert.match(
    linkMarkdown("[Example](link%20example.txt)"),
    /link%20example.txt/,
  );
});

test("compact transcript keeps diffs and expands routine tools on demand", async () => {
  const { transcript } = await import("../src/ui/transcript.mjs");
  const steps = [
    { title: "Running command", detail: "$ pwd" },
    { title: "File changed", detail: "test.js", lines: ["- old", "+ new"] },
  ];
  const options = {
    log: [
      {
        title: "Claude",
        rich: true,
        steps,
        summary: "3s",
        body: "The edited file is ready for review.",
      },
    ],
    width: 30,
    accent: "cyan",
    safe: String,
    format: String,
    steps: [],
  };
  const compact = transcript(options).join("\n");
  assert.doesNotMatch(compact, /pwd/);
  assert.match(compact, /Ctrl\+T/);
  assert.match(compact, /\+ new/);
  assert.match(compact, /ready\s+for review/);
  assert.match(transcript({ ...options, expanded: true }).join("\n"), /pwd/);
});

test("rate limits cannot skip planning or implementation", async () => {
  for (const role of ["plan", "code"]) {
    const f = fixture(),
      seen = [];
    f.checkpoint = async () => "approve";
    f.available = ["codex"];
    f.execute = async (a, m, p, files, s, u, r) => {
      seen.push(r);
      if (role === r) throw Error("Quota exceeded");
      return { a, text: "OK" };
    };
    f.ask = async ({ items }) => {
      assert.ok(!items.some((i) => i.startsWith("Skip")));
      return items.length - 1;
    };
    assert.equal(await runWorkflow(f), false);
    assert.equal(seen.at(-1), role);
  }
});
test("fallback rechecks gateway consent before sending", async () => {
  const old = process.env.ANTHROPIC_BASE_URL;
  process.env.ANTHROPIC_BASE_URL = "https://example.invalid";
  try {
    const f = fixture(),
      seen = [];
    f.available = ["codex", "claude"];
    f.execute = async (a) => {
      seen.push(a);
      throw Error("429");
    };
    f.ask = async () => 0;
    f.authorize = async (a, route) => {
      seen.push(route);
      return false;
    };
    assert.equal(await runWorkflow(f), false);
    assert.deepEqual(seen, ["codex", "example.invalid"]);
  } finally {
    if (old === undefined) delete process.env.ANTHROPIC_BASE_URL;
    else process.env.ANTHROPIC_BASE_URL = old;
  }
});
test("manual Google conversations use the same key for lookup", async () => {
  const { nativeKey } = await import("../src/core/workflow.mjs");
  const f = fixture();
  f.steps = [{ role: "chat", a: "agy", model: "m" }];
  await runWorkflow(f);
  assert.equal(
    f.session.native[nativeKey("agy", "m", "chat", "manual")].id,
    "123",
  );
});
test("manual multi-edit, rename and delete each prompt and reject stale files", async () => {
  const { approveEdits } = await import("../src/agents/manual.mjs");
  const file = "beta-file.txt",
    dest = "beta-moved.txt";
  fs.writeFileSync(file, "old text");
  let count = 0;
  const runEdit = async (
    spec,
    ask = async () => {
      count++;
      return 1;
    },
  ) =>
    approveEdits(
      { text: "```tria-edit\n" + JSON.stringify(spec) + "\n```" },
      ask,
      noop,
      AbortSignal.timeout(1000),
    );
  await runEdit({
    path: file,
    edits: [
      { before: "old", after: "new" },
      { before: "text", after: "words" },
    ],
  });
  assert.equal(fs.readFileSync(file, "utf8"), "new words");
  await runEdit({ path: file, renameTo: dest });
  assert.equal(fs.existsSync(file), false);
  await runEdit({ path: dest, delete: true }, async () => {
    fs.writeFileSync(dest, "external");
    return 1;
  });
  assert.equal(fs.readFileSync(dest, "utf8"), "external");
  await runEdit({ path: dest, delete: true });
  assert.equal(fs.existsSync(dest), false);
  assert.equal(count, 3);
});
test("plain json fences do not trigger manual edit prompts and inspect guards paths", async () => {
  const { approveEdits, inspect } = await import("../src/agents/manual.mjs");
  const never = async () => assert.fail("Unexpected edit prompt");
  await approveEdits(
    {
      text: '```json\n{"path":"README.md","delete":true}\n```',
    },
    never,
    noop,
    AbortSignal.timeout(1000),
  );
  assert.throws(() => inspect("../escape.md"), /Invalid project path/);
  assert.throws(() => inspect("/tmp/escape.md"), /Invalid project path/);
  assert.throws(() => inspect(".env"), /Outside project or excluded/);
  const base = fs.mkdtempSync(path.join(os.tmpdir(), "tria-root-"));
  const real = path.join(base, "real");
  const link = path.join(base, "link");
  const old = process.cwd();
  try {
    fs.mkdirSync(real);
    fs.symlinkSync(real, link, process.platform === "win32" ? "junction" : "dir");
    fs.writeFileSync(path.join(real, "ok.txt"), "hello");
    process.chdir(link);
    assert.equal(inspect("ok.txt"), "hello");
  } finally {
    process.chdir(old);
    fs.rmSync(base, { recursive: true, force: true });
  }
});
test("undo restores only the chosen file and refuses subsequent edits", async () => {
  const { beginChanges, undo, sessionFiles } =
    await import("../src/core/changes.mjs");
  const session = {};
  fs.writeFileSync("restore.txt", "original");
  fs.writeFileSync("outside.txt", "pre-existing change");
  const finish = beginChanges(session, "task");
  fs.writeFileSync("restore.txt", "updated");
  fs.writeFileSync("another.txt", "added");
  finish();
  assert.ok(session.changes[0].files.includes("another.txt"));
  const entries = sessionFiles(session);
  assert.deepEqual(entries.map((f) => f.path).sort(), [
    "another.txt",
    "restore.txt",
  ]);
  assert.match(
    entries.find((f) => f.path === "restore.txt").diff,
    /-original\n(?:\\ No newline at end of file\n)?\+updated/,
  );
  assert.deepEqual(sessionFiles({}), []);
  assert.equal(sessionFiles(JSON.parse(JSON.stringify(session))).length, 2);
  assert.ok(!JSON.stringify(session).includes("original"));
  const pick = async ({ title, items }) =>
    title.startsWith("Choose a file")
      ? items.indexOf("restore.txt")
      : title.startsWith("Choose")
        ? 0
        : 1;
  fs.writeFileSync("restore.txt", "external");
  await assert.rejects(undo(session, pick), /changed/);
  fs.writeFileSync("restore.txt", "updated");
  await undo(session, pick);
  assert.equal(fs.readFileSync("restore.txt", "utf8"), "original");
  assert.equal(fs.readFileSync("another.txt", "utf8"), "added");
  assert.deepEqual(
    sessionFiles(session).map((f) => f.path),
    ["another.txt"],
  );
});
test("file revert confirms the complete history and protects external edits", async () => {
  const {beginChanges,undo,sessionFiles}=await import("../src/core/changes.mjs");
  const session={},file="two-turns.txt";
  fs.writeFileSync(file,"initial");
  for (const value of ["first","second"]){
    const finish=beginChanges(session,value);
    fs.writeFileSync(file,value);
    finish();
  }
  await undo(session,async()=>0,file);
  assert.equal(fs.readFileSync(file,"utf8"),"second");
  await assert.rejects(undo(session,async()=>{
    fs.writeFileSync(file,"external");
    return 1;
  },file),/changed during confirmation/);
  assert.equal(fs.readFileSync(file,"utf8"),"external");
  fs.writeFileSync(file,"second");
  await undo(session,async({details})=>{
    assert.match(details,/- second\n\+ initial/);
    return 1;
  },file);
  assert.equal(fs.readFileSync(file,"utf8"),"initial");
  assert.deepEqual(sessionFiles(session),[]);
});
test("one-shot Full access cannot carry over into a queue", async () => {
  const { queuedAccess } = await import("../src/core/controls.mjs");
  assert.equal(queuedAccess("full", true), "manual");
  assert.equal(queuedAccess("full", false), "full");
  assert.equal(queuedAccess("plan", true), "plan");
});
test("model menus include configured model IDs", async () => {
  const { models } = await import("../src/agents/engines.mjs");
  process.env.ANTHROPIC_DEFAULT_SONNET_MODEL = "custom-coder";
  try {
    assert.ok((await models("free")).includes("custom-coder"));
  } finally {
    delete process.env.ANTHROPIC_DEFAULT_SONNET_MODEL;
  }
});

test("long diffs expand and keep the file name", async () => {
  const { transcript } = await import("../src/ui/transcript.mjs");
  const lines = Array.from({ length: 24 }, (_, i) => "+ added " + i);
  const data = {
    log: [],
    steps: [{ title: "File changed", detail: "long.txt", lines }],
    accent: "cyan",
    width: 80,
    safe: String,
    format: String,
  };
  const short = transcript(data).join("\n");
  assert.match(short, /long.txt/);
  assert.match(short, /12 more lines/);
  assert.doesNotMatch(short, /added 23/);
  assert.match(transcript({ ...data, expanded: true }).join("\n"), /added 23/);
});
test("MCP discovery initializes and lists without executing a tool", async () => {
  const { testMcp } = await import("../src/core/diagnostics.mjs");
  const original = globalThis.fetch,
    calls = [];
  try {
    globalThis.fetch = async (url, opts) => {
      const msg = JSON.parse(opts.body);
      calls.push(msg.method);
      if (!msg.id) return new Response(null, { status: 202 });
      const result =
        msg.method === "initialize"
          ? {
              serverInfo: { name: "example" },
              protocolVersion: "2025-06-18",
              capabilities: { tools: {} },
            }
          : { tools: [{ name: "read" }] };
      return Response.json({ jsonrpc: "2.0", id: msg.id, result });
    };
    assert.match(
      await testMcp("https://example.invalid/mcp"),
      /Connected.*example[\s\S]+read/,
    );
    assert.deepEqual(calls, [
      "initialize",
      "notifications/initialized",
      "tools/list",
    ]);
  } finally {
    globalThis.fetch = original;
  }
});

test("saved slash workflows scope skills and pass results across providers", async () => {
  const { prepareFlow, validName } = await import("../src/ui/workflows.mjs");
  fs.writeFileSync(
    "audit-skill.md",
    "Inspect $ARGUMENTS for regression risks.",
  );
  const known = new Map([["ponytail-audit", "audit-skill.md"]]);
  for (const name of [
    "workflow",
    "usage",
    "ponytail-audit",
    "role",
    "claude",
    "bad name",
  ])
    assert.equal(validName(name, known), false);
  const spec = [
    {
      a: "claude",
      model: "auditor",
      skill: "ponytail-audit",
      instruction: "Audit",
    },
    {
      a: "codex",
      model: "fixer",
      write: true,
      instruction: "Fix verified findings",
    },
    { a: "codex", model: "verifier", instruction: "Check the result" },
  ];
  const f = fixture();
  f.steps = prepareFlow("audit-fix", spec, "src/ui", known);
  f.q = "src/ui";
  f.access = "edits";
  const calls = [];
  f.execute = async (a, m, p, files, signal, stream, role, opts) => {
    calls.push({ a, m, p, mode: opts.mode });
    return {
      a,
      model: m,
      text: ["Finding A", "Resolved A", "Looks good"][calls.length - 1],
      nativeId: "private",
    };
  };
  f.ask = async () => 1;
  assert.equal(await runWorkflow(f), true);
  assert.deepEqual(
    calls.map((c) => [c.a, c.m, c.mode]),
    [
      ["claude", "auditor", "plan"],
      ["codex", "fixer", "edits"],
      ["codex", "verifier", "plan"],
    ],
  );
  assert.match(calls[0].p, /Inspect src\/ui for regression/);
  assert.doesNotMatch(calls[1].p, /Inspect src\/ui for regression/);
  assert.match(calls[1].p, /Finding A/);
  assert.match(calls[2].p, /Resolved A/);
  assert.equal(f.session.native, undefined);
  calls.length = 0;
  f.ask = async () => 0;
  assert.equal(await runWorkflow(f), false);
  assert.equal(calls.length, 1);
  await assert.rejects(runWorkflow({ ...f, access: "plan" }), /Plan mode/);
  assert.equal(calls.length, 1);
  assert.throws(
    () => prepareFlow("audit-fix", spec, "", new Map()),
    /Missing skill/,
  );
});
test("workflow builder saves a blank workflow with custom step instructions", async () => {
  const { workflowMenu } = await import("../src/ui/workflows.mjs");
  const { installed } = await import("../src/agents/engines.mjs");
  const prior = installed.slice();
  installed.splice(0, installed.length, "claude");
  const db = { roles: {}, choices: {}, recent: {}, flows: {} };
  try {
    const replies = [
      0,
      "/quick-check",
      0,
      0,
      "Check test coverage",
      0,
      0,
      0,
      2,
    ];
    await workflowMenu({
      db,
      agent: "claude",
      ask: async (spec) =>
        spec.title.includes("Reasoning effort") ? 0 : replies.shift(),
      work: noop,
      add: noop,
      save: noop,
      start: true,
    });
    assert.deepEqual(db.flows["quick-check"], [
      {
        instruction: "Check test coverage",
        effort: "",
        write: false,
        a: "claude",
        model: "",
      },
    ]);
    assert.equal(replies.length, 0);
  } finally {
    installed.splice(0, installed.length, ...prior);
  }
});

test("Antigravity offers only a single approval and preserves restricted mode", async () => {
  const { permissionReply } = await import("../src/agents/agy-turn.mjs");
  const params = {
    toolCall: {
      kind: "execute",
      title: "pwd",
      rawInput: { CommandLine: "pwd" },
    },
    options: [
      { kind: "allow_always", optionId: "always" },
      { kind: "allow_once", optionId: "one" },
    ],
  };
  const never = async () => assert.fail("Unexpected permission prompt");
  assert.equal(
    (
      await permissionReply(
        params,
        "plan",
        async (spec) => {
          assert.match(spec.title, /plan mode/);
          return 0;
        },
        "darwin",
      )
    ).outcome.outcome,
    "cancelled",
  );
  const granted = await permissionReply(
    { ...params, toolCall: { kind: "read", title: "README.md" } },
    "plan",
    async (spec) => {
      assert.deepEqual(spec.items, ["Deny", "Allow once"]);
      assert.match(spec.details, /README\.md/);
      return 1;
    },
    "darwin",
  );
  assert.equal(granted.outcome.optionId, "one");
  assert.equal(
    (await permissionReply(params, "auto", async () => 0)).outcome.outcome,
    "cancelled",
  );
  assert.equal(
    (
      await permissionReply(
        { ...params, options: [params.options[0]] },
        "auto",
        never,
      )
    ).outcome.outcome,
    "cancelled",
  );
  assert.equal(
    (
      await permissionReply(
        { ...params, toolCall: { kind: "edit", title: "edit" } },
        "plan",
        never,
      )
    ).outcome.outcome,
    "cancelled",
  );
});
test("copy preserves line breaks, strips ANSI and keeps native selection enabled by default", async () => {
  const { copyText, copyToClipboard, mouseMode } =
    await import("../src/ui/clipboard.mjs");
  const session = {
    turns: [{ q: "question", role: "chat", a: "codex", text: "one\ntwo" }],
  };
  assert.equal(copyText(session, "answer"), "one\ntwo");
  assert.equal(copyText(session, "question"), "question");
  assert.match(copyText(session, "all"), /question[\s\S]+one\ntwo/);
  assert.equal(copyText(session, "question", "new request"), "new request");
  let copied;
  copyToClipboard("\x1b[31mred\x1b[0m\nanswer", (_, args, opts) => {
    copied = opts.input;
  });
  assert.equal(copied, "red\nanswer");
  assert.match(mouseMode(), /1000l/);
  assert.match(mouseMode(true), /1000h/);
});

test("effort options follow model metadata and supported CLI flags", async () => {
  const { codexLevels, cliLevels, agyLevels } =
    await import("../src/agents/effort.mjs");
  const rows = [
    {
      model: "one",
      isDefault: true,
      supportedReasoningEfforts: [
        { reasoningEffort: "low" },
        { reasoningEffort: "ultra" },
      ],
    },
    { model: "two", supportedReasoningEfforts: [] },
  ];
  assert.deepEqual(codexLevels(rows, ""), ["low", "ultra"]);
  assert.deepEqual(codexLevels(rows, "two"), []);
  assert.deepEqual(codexLevels(rows, "unknown"), []);
  assert.deepEqual(
    cliLevels(
      "--effort <level>  Reasoning effort\n    (low, high, xhigh, max)",
    ),
    ["low", "high", "xhigh", "max"],
  );
  assert.deepEqual(cliLevels("--model model"), []);
  assert.deepEqual(
    agyLevels(
      ["gemini-one-low", "gemini-two-high", "gemini-one-medium"],
      "gemini-one-low",
    ),
    ["low", "medium"],
  );
});
test("workflow efforts are independent and solo effort follows project model", async () => {
  const { stages } = await import("../src/core/tools.mjs");
  const { effortKey } = await import("../src/agents/effort.mjs");
  const db = {
    choices: { codex: "sample" },
    efforts: { [effortKey("codex", "sample")]: "medium" },
    roles: {
      plan: { a: "codex", model: "sample", effort: "high" },
      code: { a: "codex", model: "sample", effort: "low" },
    },
  };
  const f = fixture(),
    seen = [];
  f.steps = stages(db, "codex", true);
  f.checkpoint = async () => "approve";
  f.execute = async (a, m, p, files, signal, stream, role, opts) => {
    seen.push(opts.effort);
    return { text: "ok" };
  };
  await runWorkflow(f);
  assert.deepEqual(seen, ["high", "low", "medium"]);
  assert.equal(stages(db, "codex", false)[0].effort, "medium");
  db.choices.codex = "different";
  assert.equal(stages(db, "codex", false)[0].effort, undefined);
});

test("only current activity is shown until Ctrl+T, with stage-local history and summaries", async () => {
  const { transcript } = await import("../src/ui/transcript.mjs");
  const { stageProgress } = await import("../src/core/progress.mjs");
  const { toolStep } = await import("../src/agents/engines.mjs");
  const trace = stageProgress();
  trace.record(toolStep("Agent", { description: "Check imports" }));
  trace.record(
    toolStep("SendMessage", {
      recipient: "reviewer",
      summary: "Review dependencies",
    }),
  );
  for (let i = 0; i < 60; i++)
    trace.record(toolStep("Read", { file_path: "file-" + i + ".js" }));
  const data = {
    log: [],
    steps: trace.steps,
    busy: "/audit-fix · 1/2 · claude",
    width: 88,
    accent: "cyan",
    safe: String,
    format: String,
  };
  const short = transcript(data).join("\n");
  assert.match(short, /file-59.js/);
  assert.doesNotMatch(short, /file-58.js|Check imports/);
  trace.thinking("Reviewing ", true);
  trace.thinking("imports", true);
  assert.match(transcript(data).join("\n"), /Thinking….*Reviewing imports/);
  const full = transcript({ ...data, expanded: true }).join("\n");
  assert.match(full, /Check imports/);
  assert.match(full, /reviewer · Review dependencies/);
  assert.match(full, /file-0.js/);
  assert.match(full, /file-59.js/);
  assert.equal(trace.steps.length, 63);
});
test("stage activity stays out of handoffs and doesn't add provider calls", async () => {
  const f = fixture(),
    prompts = [];
  f.checkpoint = async () => "approve";
  f.execute = async (a, m, p, files, signal, update, role, opts) => {
    prompts.push(p);
    opts.onThinking("Progress for " + role);
    opts.onStep({ title: "Reading file", detail: role + ".js" });
    return { text: "Completed " + role };
  };
  await runWorkflow(f);
  assert.equal(prompts.length, 3);
  assert.ok(
    prompts.every((p) => !p.includes("Progress for") && !p.includes("plan.js")),
  );
  assert.deepEqual(
    f.session.turns.map((t) => t.steps.at(-1).detail),
    ["plan.js", "code.js", "review.js"],
  );
});

test("Claude workflow events show nested file reads once and keep the final answer clean", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "tria-claude-progress-")),
    old = process.env.PATH;
  const events = [
    {
      type: "assistant",
      message: {
        content: [
          {
            type: "tool_use",
            id: "task",
            name: "Agent",
            input: { description: "Review changes" },
          },
        ],
      },
    },
    {
      type: "stream_event",
      parent_tool_use_id: "task",
      event: {
        index: 0,
        type: "content_block_start",
        content_block: { type: "tool_use", name: "Read", id: "file" },
      },
    },
    ...['{"file_path":"src/', 'main.js"}'].map((partial_json) => ({
      type: "stream_event",
      parent_tool_use_id: "task",
      event: {
        index: 0,
        type: "content_block_delta",
        delta: { type: "input_json_delta", partial_json },
      },
    })),
    {
      type: "stream_event",
      parent_tool_use_id: "task",
      event: { index: 0, type: "content_block_stop" },
    },
    {
      type: "assistant",
      parent_tool_use_id: "task",
      message: {
        content: [
          {
            type: "tool_use",
            id: "file",
            name: "Read",
            input: { file_path: "src/main.js" },
          },
        ],
      },
    },
    {
      type: "stream_event",
      event: {
        delta: { type: "thinking_delta", thinking: "not part of the answer" },
      },
    },
    {
      type: "assistant",
      message: {
        content: [
          {
            type: "tool_use",
            id: "send",
            name: "SendMessage",
            input: { to: "reviewer", summary: "Check imports" },
          },
        ],
      },
    },
    { type: "result", result: "Ready" },
  ];
  try {
    fixtureProgram(
      path.join(dir, "claude"),
      "#!/usr/bin/env node\nfor(const event of " +
        JSON.stringify(events) +
        ")console.log(JSON.stringify(event));",
    );
    process.env.PATH = dir + path.delimiter + old;
    const f = fixture();
    delete f.execute;
    f.steps = [{ a: "claude", role: "chat", model: "test" }];
    f.access = "edits";
    const shown = [];
    f.onStep = (s) => shown.push(s);
    await runWorkflow(f);
    assert.deepEqual(
      shown.map((s) => s.title),
      ["Delegating", "Reading file", "Thinking", "Messaging"],
    );
    assert.equal(shown[1].detail, "src/main.js");
    assert.equal(shown[3].detail, "reviewer · Check imports");
    assert.equal(f.session.turns[0].text, "Ready");
    assert.doesNotMatch(JSON.stringify(shown), /not part of the answer/);
  } finally {
    process.env.PATH = old;
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
  }
});

import { approvalView, commandPreview } from "../src/ui/approval.mjs";

test("approval summarizes only simple find exclusions and preserves the exact command", () => {
  const command =
    "find . -maxdepth 4 -not -path './.git*' -not -name '*.map' | sort";
  const request = {
    title: "Antigravity · " + command,
    details: JSON.stringify({
      action: command,
      input: { CommandLine: command, Cwd: "/project" },
    }),
  };
  const view = approvalView(request);
  assert.equal(view.title, "Antigravity · Run command?");
  assert.equal(
    view.details,
    '$ find . -maxdepth 4 [2 exclusions] | sort\n"input"  {"Cwd":"/project"}',
  );
  assert.equal(approvalView(request, true).details.split(command).length, 2);
  for (const suffix of [" && echo more", " > output", "; pwd"])
    assert.equal(commandPreview(command + suffix), command + suffix);
  const diff = { title: "Apply?", details: "file\n- old\n+ new" };
  assert.deepEqual(approvalView(diff), diff);
});

test("Antigravity read steps can approve the workflow file listing once", async () => {
  const { permissionReply } = await import("../src/agents/agy-turn.mjs");
  const command =
    "rg --files --hidden -g '!.git' -g '!node_modules' -g '!dist' -g '!build' -g '!.tria' -g '!coverage' -g '!.DS_Store'";
  const request = (cmd) => ({
    toolCall: { kind: "execute", title: cmd, rawInput: { CommandLine: cmd } },
    options: [{ kind: "allow_once", optionId: "once" }],
  });
  const granted = await permissionReply(
    request(command),
    "plan",
    async (spec) => {
      assert.match(spec.title, /plan mode/);
      assert.equal(JSON.parse(spec.details).input.CommandLine, command);
      assert.match(approvalView(spec).details, /7 exclusions/);
      assert.equal(approvalView(spec, true).details, "$ " + command);
      return 1;
    },
  );
  assert.equal(granted.outcome.optionId, "once");
  for (const suffix of [
    " > file",
    "; echo hi",
    " && touch file",
    "\nsecond",
    " | sort",
  ]) {
    assert.equal(
      (
        await permissionReply(request(command + suffix), "plan", () =>
          assert.fail(),
        )
      ).outcome.outcome,
      "cancelled",
    );
  }
});

test("task routes isolate checks, local menus and agent turns", async () => {
  const { commandRoute, BackgroundTasks } =
    await import("../src/core/tasks.mjs");
  for (const c of [
    "/tasks",
    "/queue",
    "/help",
    "/tools",
    "/changes",
    "/fonts",
    "/files",
    "/next",
  ])
    assert.equal(commandRoute(c), "immediate");
  for (const c of ["/doctor", "/usage", "/diff"])
    assert.equal(commandRoute(c), "background");
  for (const c of [
    "/workflow",
    "/clear",
    "/undo",
    "/mode",
    "/audit-fixed",
    "hello",
  ])
    assert.equal(commandRoute(c), "turn");
  assert.equal(commandRoute("/ignore", "dist"), "turn");
  const tasks = new BackgroundTasks(),
    results = [];
  const run = (label) =>
    tasks.run(
      label,
      async (signal) => {
        await new Promise((resolve) =>
          signal.addEventListener("abort", resolve),
        );
        return ["unexpected", "stale"];
      },
      (...args) => results.push(args),
      () => {},
    );
  const one = run("one"),
    two = run("two");
  tasks.jobs.get(1).stop();
  await one;
  assert.equal(tasks.jobs.size, 1);
  tasks.stopAll();
  await two;
  assert.equal(tasks.jobs.size, 0);
  assert.deepEqual(results, []);
});

test("read-only Claude and gateway grant only reviewed reads", async () => {
  for (const tool_name of ["Read", "Glob", "Grep", "Bash"]) {
    const req = {
      subtype: "can_use_tool",
      tool_name,
      input: { command: "rg --files --hidden -g '!.git'" },
    };
    assert.equal(
      (await claudeControl(req, answers(1), "plan")).behavior,
      "allow",
    );
    assert.equal(
      (await claudeControl(req, answers(0), "plan")).behavior,
      "deny",
    );
  }
  for (const tool_name of ["Write", "Edit", "Bash", "ExitPlanMode"]) {
    const req = {
      subtype: "can_use_tool",
      tool_name,
      input: { command: "rg --files > result" },
    };
    assert.equal(
      (await claudeControl(req, () => assert.fail(), "plan")).behavior,
      "deny",
    );
  }
});

test("chat sessions stay separate across mode switches", async () => {
  const { nativeKey } = await import("../src/core/workflow.mjs");
  for (const agent of ["agy", "codex", "gemini", "claude", "free"]) {
    const modes = [
      "plan",
      "manual",
      "edits",
      "full",
      ...(agent === "gemini" ? [] : ["auto"]),
    ];
    const keys = modes.map((mode) => nativeKey(agent, "demo", "chat", mode));
    assert.equal(new Set(keys).size, keys.length);
    assert.equal(
      nativeKey(agent, "demo", "review", "full"),
      nativeKey(agent, "demo", "review", "plan"),
    );
  }
});

test("workflows migrate across project folders without sharing chat or losing conflicting names", async () => {
  const { workflowStore } = await import("../src/core/flow-store.mjs");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "tria-flows-"));
  try {
    const project = (n) => path.join(dir, n.repeat(64) + ".json");
    for (const key of ["a", "b"])
      fs.writeFileSync(
        project(key),
        JSON.stringify({
          sessions: [{ notes: "private notes" }],
          flows: { review: [{ a: "agy", instruction: key, write: false }] },
        }),
      );
    const first = workflowStore(dir, project("a"));
    assert.equal(first.flows.review[0].instruction, "a");
    assert.equal(first.flows["review-2"][0].instruction, "b");
    const other = workflowStore(dir, project("c"));
    first.flows.extra = first.flows.review;
    first.save();
    delete other.flows.review;
    other.save();
    first.refresh();
    assert.ok(first.flows.extra);
    assert.equal(first.flows.review, undefined);
    assert.doesNotMatch(
      fs.readFileSync(path.join(dir, "workflows.json"), "utf8"),
      /private notes/,
    );
    assert.equal(workflowStore(dir, project("a")).flows.review, undefined);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
  }
});

test("voice helper inserts a draft only after finish and discards cancelled speech", async () => {
  const { dictate, appendTranscript } = await import("../src/ui/dictation.mjs");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "tria-voice-"));
  try {
    const bin = fixtureProgram(path.join(dir,"voice"),`console.log(JSON.stringify({status:"Listening"}));process.stdin.resume();process.stdin.on("end",()=>console.log(JSON.stringify({text:"hello world"})))`);
    const first = dictate(() => {}, bin);
    first.finish();
    assert.equal(
      appendTranscript("draft", await first.result),
      "draft hello world",
    );
    assert.equal(appendTranscript("draft ", "two\nlines"), "draft two lines");
    const second = dictate(() => {}, bin);
    second.cancel();
    assert.equal(await second.result, "");
  } finally {
    fs.rmSync(dir, { force: true, recursive: true });
  }
});

for (const command of [
  'grep -rn "stopGroup" src/',
  'rg -n "apple|pear|orange" src/menu.jsx',
])
  test(
    "Manual read phase asks once and honors the answer for " + command,
    async () => {
      const { permissionReply } = await import("../src/agents/agy-turn.mjs");

      const params = {
        toolCall: {
          title: command,
          kind: "execute",
          rawInput: { CommandLine: command },
        },
        options: [{ kind: "allow_once", optionId: "one" }],
      };
      const f = fixture();
      f.access = "manual";
      f.steps = [{ a: "agy", role: "chat", model: "demo" }];
      let asked = 0;
      f.ask = async (spec) => {
        asked++;
        assert.equal(JSON.parse(spec.details).input.CommandLine, command);
        assert.deepEqual(spec.items, ["Deny", "Allow once"]);
        return 1;
      };
      f.execute = async (a, m, p, files, signal, update, role, opts) => {
        assert.equal(opts.mode, "plan");
        const result = await permissionReply(params, opts.mode, opts.ask);
        assert.equal(result.outcome.optionId, "one");
        return { text: "done" };
      };
      await runWorkflow(f);
      assert.equal(asked, 1);
      assert.equal(
        (await permissionReply(params, "plan", answers(0))).outcome.outcome,
        "cancelled",
      );
      assert.equal(
        (
          await claudeControl(
            { subtype: "can_use_tool", tool_name: "Bash", input: { command } },
            answers(1),
            "plan",
          )
        ).behavior,
        "allow",
      );
    },
  );
test("read search accepts quoted arguments and rejects shell operations", async () => {
  const { readCommand } = await import("../src/agents/interaction.mjs");
  for (const cmd of [
    '/usr/bin/grep -RinE "apple|pear" src/',
    "grep --recursive -n 'two words' src",
    "rg -ni 'fruit|tree' src",
    'rg -n -C 2 "a b" "some file"',
    "rg -g '*.js' fruit .",
    "rg --files --hidden",
    "rg -n fruit src",
  ])
    assert.equal(readCommand(cmd), true, cmd);
  for (const cmd of [
    'grep -rn "stopGroup" src/ > out',
    'grep -rn "stopGroup" src/ && touch out',
    'grep -rn "$(pwd)" src/',
    'grep -rn "stopGroup" src/ | sort',
    'rg -rn "stopGroup" src/',
    'rg -n "fruit" | sort',
    'rg -n "fruit" > file',
    'rg "fruit" && echo ok',
    'rg "fruit"; echo ok',
    'rg "fruit"\necho ok',
    'rg "$(echo fruit)"',
    "rg --pre tool fruit",
    'rg "fruit" --pre=tool',
    'rg -n "fruit',
  ])
    assert.equal(readCommand(cmd), false, cmd);
});

test("Whisper passes paths as separate arguments and normalizes the transcript", async () => {
  const { transcribeWav } = await import("../src/ui/whisper.mjs");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "tria local voice "));
  try {
    const cli = fixtureProgram(path.join(dir,"voice test"),`if(process.argv[3]!=="my model"||process.argv[5]!=="audio file.wav")process.exit(1); console.log(" A draft");console.log("for review. ")`);
    const config = { cli, model: "my model" };
    assert.equal(
      await transcribeWav(config, "audio file.wav"),
      "A draft for review.",
    );
    await assert.rejects(
      transcribeWav(config, "audio file.wav", AbortSignal.abort()),
      { name: "AbortError" },
    );
  } finally {
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
  }
});

test("live Whisper bounds preview work and keeps the entire recording for the draft", async () => {
  const { liveWhisper } = await import("../src/ui/whisper.mjs");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "tria-live-"));
  try {
    const frames = [],
      calls = [];
    let release, started;
    const ready = new Promise((r) => (started = r));
    const run = async (_, wav, signal, seconds) => {
      const data = fs.readFileSync(wav);
      assert.equal(data.toString("ascii", 0, 4), "RIFF");
      assert.equal(data.readUInt32LE(24), 16000);
      assert.equal(data.readUInt32LE(40), data.length - 44);
      calls.push(data.length - 44);
      if (seconds) {
        started();
        return new Promise(
          (resolve) => (release = () => resolve("draft preview")),
        );
      }
      return "complete recording";
    };
    const live = liveWhisper({}, dir, (text) => frames.push(text), run);
    live.push(Buffer.alloc(32000));
    live.meter(0.6);
    await ready;
    live.push(Buffer.alloc(320000));
    live.meter(0.7);
    release();
    await new Promise((r) => setImmediate(r));
    assert.deepEqual(frames, ["draft preview"]);
    assert.equal(
      await live.finish(new AbortController().signal),
      "complete recording",
    );
    assert.deepEqual(calls, [32000, 352000]);
    const silence = liveWhisper({}, dir, () => assert.fail(), run);
    silence.push(Buffer.alloc(32000));
    silence.meter(0);
    await assert.rejects(
      silence.finish(new AbortController().signal),
      /No speech/,
    );
  } finally {
    fs.rmSync(dir, { force: true, recursive: true });
  }
});

test("Amharic selects multilingual Whisper for live and final text", async () => {
  const { whisperConfig, transcribeWav } =
    await import("../src/ui/whisper.mjs");
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "tria-am-"));
  const english = path.join(root, "ggml-small.en-q5_1.bin"),
    multi = path.join(root, "multi.bin");
  const old = { ...process.env };
  try {
    const cli=fixtureProgram(path.join(root,"whisper-cli"),`if(process.argv[process.argv.indexOf("-l")+1]!=="am")process.exit(1);console.log("ሰላም ዓለም")`);
    fs.writeFileSync(english, "");
    fs.writeFileSync(multi, "");
    process.env.TRIA_WHISPER_CLI = cli;
    process.env.TRIA_WHISPER_MODEL = english;
    process.env.TRIA_WHISPER_AM_MODEL = multi;
    assert.equal(whisperConfig("en").model, english);
    const config = whisperConfig("am");
    assert.equal(config.model, multi);
    for (const preview of [1, undefined])
      assert.equal(
        await transcribeWav(config, "fixture.wav", undefined, preview),
        "ሰላም ዓለም",
      );
  } finally {
    for (const k of [
      "TRIA_WHISPER_CLI",
      "TRIA_WHISPER_MODEL",
      "TRIA_WHISPER_AM_MODEL",
    ])
      if (old[k] === undefined) delete process.env[k];
      else process.env[k] = old[k];
    fs.rmSync(root, { recursive: true, force: true });
  }
});
test("Apple inline transcription delivers levels, drafts and the final text separately", async () => {
  const { dictate } = await import("../src/ui/dictation.mjs");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "tria-apple-"));
  try {
    const cli = fixtureProgram(path.join(dir,"mic"),`for(const event of [{status:"Apple"},{level:"0.55"},{partial:"A test"}])console.log(JSON.stringify(event));process.stdin.resume();process.stdin.on("end",()=>console.log(JSON.stringify({text:"A test sentence."})))`);
    let ready;
    const partial = new Promise((resolve) => (ready = resolve));
    const events = [];
    const active = dictate(
      (s) => events.push(s),
      cli,
      "apple",
      (e) => {
        events.push(e);
        if (e.partial) ready();
      },
    );
    await partial;
    active.finish();
    assert.equal(await active.result, "A test sentence.");
    assert.deepEqual(events.slice(0, 3), [
      "Apple",
      { level: 0.55 },
      { partial: "A test" },
    ]);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
  }
});

test("Manual routes entire command chains to the user even in workflow read steps", async () => {
  const { permissionReply } = await import("../src/agents/agy-turn.mjs");
  const { codexReply } = await import("../src/agents/codex-turn.mjs");
  const command =
    'grep -rn "stopGroup" src/ | sort > results.txt && cat results.txt';
  for (const role of ["chat", "review"]) {
    const f = fixture();
    f.access = "manual";
    f.steps = [{ a: "agy", model: "demo", role }];
    let prompts = 0;
    f.execute = async (a, m, p, files, signal, stream, r, opts) => {
      assert.equal(opts.manualCommands, true);
      const params = {
        toolCall: {
          title: "Search",
          kind: "execute",
          rawInput: { CommandLine: command },
        },
        options: [{ kind: "allow_once", optionId: "one" }],
      };
      for (const choice of [0, 1]) {
        const ask = async (spec) => {
          prompts++;
          assert.ok(spec.details.includes("results.txt && cat results.txt"));
          return choice;
        };
        const reply = await permissionReply(
          params,
          opts.mode,
          ask,
          process.platform,
          undefined,
          opts.manualCommands,
        );
        assert.equal(reply.outcome.outcome, choice ? "selected" : "cancelled");
        const response = await claudeControl(
          { subtype: "can_use_tool", tool_name: "Bash", input: { command } },
          ask,
          opts.mode,
          opts.manualCommands,
        );
        assert.equal(response.behavior, choice ? "allow" : "deny");
        const codex = await codexReply(
          "item/commandExecution/requestApproval",
          { command },
          opts.mode,
          ask,
          opts.manualCommands,
        );
        assert.equal(codex.decision, choice ? "accept" : "decline");
      }
      assert.equal(
        (await permissionReply(params, "plan", answers(1))).outcome.outcome,
        "cancelled",
      );
      return { text: "done" };
    };
    await runWorkflow(f);
    assert.equal(prompts, 6);
  }
});

for (const [language, first, second] of [
  ["en", "First phrase", "second phrase"],
  ["am", "ሰላም", "እንዴት ነህ"],
]) {
  test(
    "live Whisper retains " +
      language +
      " phrases across pauses and the old eight-second boundary",
    async () => {
      const { liveWhisper } = await import("../src/ui/whisper.mjs");
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), "tria-pauses-"));
      const frames = [],
        sizes = [];
      let next;
      const run = async (_, wav) => {
        sizes.push(fs.statSync(wav).size - 44);
        return sizes.length <= 2 ? first : second;
      };
      const live = liveWhisper(
        { language },
        dir,
        (text) => {
          frames.push(text);
          next();
        },
        run,
      );
      async function feed(seconds, level) {
        const frame = new Promise((resolve) => {
          next = resolve;
        });
        live.push(Buffer.alloc(seconds * 32000));
        live.meter(level);
        await frame;
      }
      try {
        await feed(10, 0.7);
        await feed(0.6, 0);
        await feed(2, 0.6);
        assert.deepEqual(frames, [first, first, first + " " + second]);
        assert.equal(
          await live.finish(new AbortController().signal),
          first + " " + second,
        );
        assert.deepEqual(sizes, [320000, 328000, 75200, 75200]);
      } finally {
        await live.stop();
        fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
      }
    },
  );
}

test("font setup works across projects and preserves VS Code JSONC on upgrades", async () => {
  const { installFonts } = await import("../src/fonts/install.mjs");
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "tria-fonts-"));
  try {
    const user = path.join(home, "Library/Application Support/Code/User");
    fs.mkdirSync(user, { recursive: true });
    const file = path.join(user, "settings.json");
    fs.writeFileSync(
      file,
      '{\n // existing\n "editor.fontFamily": "Geist Mono, monospace",\n}\n',
    );
    assert.equal(installFonts(home, "darwin"), true);
    const first = fs.readFileSync(file, "utf8");
    assert.match(first, /\/\/ existing/);
    assert.match(first, /Geist Mono, Nyala, 'Noto Serif Ethiopic', monospace/);
    assert.ok(
      fs.existsSync(path.join(home, "Library/Fonts/NotoSerifEthiopic-VF.ttf")),
    );
    assert.equal(installFonts(home, "darwin"), undefined);
    assert.equal(fs.readFileSync(file, "utf8"), first);
    fs.writeFileSync(file, "{broken");
    assert.throws(() => installFonts(home, "darwin"), /invalid JSONC/);
    assert.equal(fs.readFileSync(file, "utf8"), "{broken");
  } finally {
    fs.rmSync(home, { recursive: true, force: true });
  }
});

test("saved project permissions survive reopening without restoring Full Access", async () => {
  const { savedAccess } = await import("../src/core/controls.mjs");
  const { openProject } = await import("../src/core/store.mjs");
  const cwd = process.cwd();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "tria-reopen-"));
  try {
    process.chdir(dir);
    const { db, save } = openProject();
    assert.equal(savedAccess(db, "agy"), "manual");
    for (const mode of ["auto", "edits", "plan", "manual", "full", "invalid"]) {
      db.permissionMode = mode;
      save();
      const reopened = openProject().db;
      assert.equal(
        savedAccess(reopened, "agy"),
        ["full", "invalid"].includes(mode) ? "manual" : mode,
      );
      if (mode === "auto") {
        assert.equal(savedAccess(reopened, "gemini"), "manual");
        assert.equal(savedAccess(reopened, "codex"), "auto");
      }
    }
  } finally {
    process.chdir(cwd);
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
  }
});

test("audit-fixed asks for npm test in Auto and retains the editing checkpoint", async () => {
  const { permissionReply } = await import("../src/agents/agy-turn.mjs");
  const params = {
    toolCall: {
      kind: "execute",
      title: "npm test",
      rawInput: { CommandLine: "npm test" },
    },
    options: [{ kind: "allow_once", optionId: "one" }],
  };
  for (const access of ["auto", "edits", "manual", "full", "plan"]) {
    const f = fixture();
    f.access = access;
    f.steps = [
      {
        a: "agy",
        role: "review",
        custom: { label: "Audit", instruction: "Audit" },
      },
    ];
    if (access !== "plan")
      f.steps.push({
        a: "agy",
        role: "code",
        custom: { label: "Fix", instruction: "Fix" },
      });
    const events = [];
    f.ask = async (spec) => {
      events.push(
        spec.title.includes("Run command") ? "command" : "checkpoint",
      );
      return 1;
    };
    f.execute = async (a, m, p, files, signal, stream, role, opts) => {
      if (role === "review") {
        const reply = await permissionReply(
          params,
          opts.mode,
          opts.ask,
          process.platform,
          undefined,
          opts.manualCommands,
        );
        assert.equal(
          reply.outcome.outcome,
          access === "plan" ? "cancelled" : "selected",
        );
        const edit = await permissionReply(
          { ...params, toolCall: { kind: "edit", title: "Edit file" } },
          opts.mode,
          opts.ask,
          process.platform,
          undefined,
          opts.manualCommands,
        );
        assert.equal(edit.outcome.outcome, "cancelled");
      } else events.push(opts.mode);
      return { text: "done" };
    };
    await runWorkflow(f);
    assert.deepEqual(
      events,
      access === "plan"
        ? []
        : ["command", "checkpoint", access === "manual" ? "plan" : access],
    );
  }
});

test("Antigravity ACP launches without interactive mode flags", async () => {
  const { acpArgs } = await import("../src/agents/agy-turn.mjs");
  const { advice } = await import("../src/core/diagnostics.mjs");
  for (const mode of ["plan", "manual", "auto", "edits"])
    assert.deepEqual(acpArgs(mode), ["acp", "--stdio"]);
  assert.deepEqual(acpArgs("full"), [
    "acp",
    "--stdio",
    "--dangerously-skip-permissions",
  ]);
  const msg = advice(
    Error(
      "Usage: agy acp\n --login Sign in\nError: flags provided but not defined: -mode",
    ),
  );
  assert.match(msg, /-mode/);
  assert.match(msg, /doctor/);
  assert.doesNotMatch(msg, /login|\/auth/);
});

test("native selection releases click and drag capture", async () => {
  const { mouseMode } = await import("../src/ui/clipboard.mjs");
  for (const code of [1000, 1002, 1003, 1006])
    assert.ok(mouseMode(false).includes("\x1b[?" + code + "l"));
  assert.doesNotMatch(mouseMode(false), /\d+h/);
});

test("chat captures wheel and drag together and releases them on exit", async () => {
  const { enterChat, leaveChat } = await import("../src/ui/clipboard.mjs");
  assert.ok(enterChat.includes("\x1b[?1007h"));
  assert.ok(enterChat.includes("\x1b[?1002h"));
  assert.ok(leaveChat.includes("\x1b[?1002l"));
  assert.ok(leaveChat.includes("\x1b[?1007l"));
});

test("session searches reuse only the same safe executable across agents", async () => {
  const { createPermissionGuard } =
    await import("../src/agents/permissions.mjs");
  const { permission } = await import("../src/agents/interaction.mjs");
  const { permissionReply } = await import("../src/agents/agy-turn.mjs");
  const db = {},
    guard = createPermissionGuard(db, () => {});
  const opts = { guard, taskRules: new Set() };
  const deny = async () => 0;
  const ask = async ({ items }) => {
    assert.match(items[3], /grep searches/);
    return 3;
  };
  const params = {
    toolCall: {
      kind: "execute",
      title: "grep -rn foo src",
      rawInput: { CommandLine: "grep -rn foo src" },
    },
    options: [{ kind: "allow_once", optionId: "yes" }],
  };
  const first = await permissionReply(
    params,
    "plan",
    ask,
    process.platform,
    undefined,
    true,
    opts,
  );
  assert.equal(first.outcome.optionId, "yes");
  const run = (command, context = opts) =>
    permission(deny, "Bash", { command }, context);
  assert.equal(
    await run('/usr/bin/grep -n "red|blue" README.md', {
      guard,
      taskRules: new Set(),
    }),
    true,
  );
  for (const cmd of [
    "rg foo src",
    "grep foo src | sort",
    "grep foo > output",
    "grep foo && echo bar",
    "grep $(pwd) src",
    "./grep foo src",
    "grep foo; echo bar",
  ])
    assert.equal(await run(cmd), false, cmd);
  assert.deepEqual(guard.list().session, ["search:grep"]);
  guard.revoke("session", "search:grep");
  assert.equal(await run("grep foo src"), false);
  await permission(async () => 2, "Bash", { command: "rg foo src" }, opts);
  assert.equal(await run("rg bar src"), true);
  assert.equal(await run("rg bar src", { guard, taskRules: new Set() }), false);
  await permission(async () => 4, "Bash", { command: "grep foo src" }, opts);
  assert.equal(await run("grep foo src"), true);
  assert.equal(await run("grep bar src"), false);
});

test("chat selection spans wide glyphs and reversed rows without escape codes", async () => {
  const { selectionRows } = await import("../src/ui/selection.mjs");
  const selected = selectionRows(
    ["abc\x1b[32m界\x1b[0m", "ሰላም!"],
    { row: 1, col: 2 },
    { row: 0, col: 3 },
  );
  assert.equal(selected.text, "界\nሰላም");
});

test("editor targets resolve line numbers and file URLs and omit missing files", async () => {
  const { existingFile, fileLink, linkMarkdown } =
    await import("../src/ui/links.mjs");
  const { clickedFile } = await import("../src/ui/selection.mjs");
  const { pathToFileURL } = await import("node:url");
  const file = path.resolve("new example.txt");
  fs.writeFileSync(file, "ok");
  const url = pathToFileURL(file).href;
  assert.equal(existingFile(url + "#L4"), file);
  assert.equal(existingFile("new example.txt:10:2"), file);
  const formatted = linkMarkdown("[open](" + url + "#L4)");
  assert.equal(clickedFile("   " + formatted, 4), file);
  fs.unlinkSync(file);
  assert.equal(fileLink(file, "open"), "open");
  assert.doesNotMatch(linkMarkdown("[open](" + url + ")"), /file:\/\/|\x1b/);
});

test("session approvals follow the displayed program, verb or script across tasks", async () => {
  const { createPermissionGuard } =
    await import("../src/agents/permissions.mjs");
  const { permission } = await import("../src/agents/interaction.mjs");
  const db = {};
  const guard = createPermissionGuard(db, () =>
    assert.fail("temporary grant persisted"),
  );
  const run = (command, ask = async () => 0) =>
    permission(ask, "Bash", { command }, { guard, taskRules: new Set() });
  for (const [first, similar, different, label] of [
    ["ls src", "ls -la tests", "ls src > report", "ls"],
    ["cat file", "cat 'another file'", "cat file && echo done", "cat"],
    ["git status", "git status --short", "git push", "git status"],
    [
      "npm run build",
      "npm run build -- --watch",
      "npm run deploy",
      "npm run build",
    ],
    ["npm test", "npm test -- src", "npm install", "npm test"],
    [
      "python3 check.py",
      "python3 check.py src",
      "python3 -c 'print(1)'",
      "python3 check.py",
    ],
    ["./tool one", "./tool two", "other/tool one", "./tool"],
  ]) {
    assert.equal(
      await run(first, async ({ items }) => {
        assert.ok(items[3].includes(label + " (any arguments)"));
        return 3;
      }),
      true,
    );
    assert.equal(await run(similar), true, similar);
    assert.equal(await run(different), false, different);
  }
  for (const cmd of [
    "ls $(pwd)",
    "ls | cat",
    "ls; echo x",
    "ls `pwd`",
    "ls\necho x",
    "ls && true",
    'ls "$HOME"',
  ])
    assert.equal(await run(cmd), false, cmd);
  guard.revoke("session", "program:ls");
  assert.equal(await run("ls src"), false);
  assert.deepEqual(db.approvals, []);
  assert.equal(
    await run('sh -c "echo first"', async ({ items }) => {
      assert.match(items[3], /exact command/);
      return 3;
    }),
    true,
  );
  assert.equal(await run('sh -c "echo second"'), false);
});

test("Parallel opens from Workflows without displacing the first saved workflow", async () => {
  const { workflowMenu } = await import("../src/ui/workflows.mjs");
  const { installed } = await import("../src/agents/engines.mjs");
  const previous = installed.slice();
  installed.splice(0, installed.length, "codex");
  try {
    const db = { flows: { audit: [{ a: "codex", instruction: "Check" }] } };
    for (const pick of ["Parallel", "/audit"]) {
      let result;
      await workflowMenu({
        db,
        agent: "codex",
        ask: async ({ items }) => {
          const index = items.findIndex((item) => item.startsWith(pick));
          if (index >= 0) return index;
          assert.match(items[0], /^Run/);
          return 0;
        },
        parallel: () => {
          result = "/parallel";
        },
        set: (value) => {
          result = value.trim();
        },
      });
      assert.equal(result, pick === "Parallel" ? "/parallel" : "/audit");
    }
  } finally {
    installed.splice(0, installed.length, ...previous);
  }
});

test("wrapped file links keep their style and click target inside the chat pane", async () => {
  const { createElement: h } = await import("react");
  const { Box, Text, renderToString } = await import("ink");
  const { stripVTControlCharacters: clean } = await import("node:util");
  const { default: width } = await import("string-width");
  const { linkMarkdown } = await import("../src/ui/links.mjs");
  const { clickedFile } = await import("../src/ui/selection.mjs");
  const { transcript } = await import("../src/ui/transcript.mjs");
  const label = "implementation_plan.md";
  const file = path.resolve("a folder with spaces", label);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, "plan");
  for (const cols of [18, 36, 82, 122]) {
    const rows = transcript({
      log: [
        {
          title: "Agent",
          rich: true,
          body:
            "Created the audit plan in [" +
            label +
            "](" +
            file +
            ") (no changes).",
        },
      ],
      width: cols,
      accent: "cyan",
      safe: String,
      format: linkMarkdown,
      steps: [],
    });
    let linked = "";
    for (const row of rows) {
      const visible = clean(row);
      assert.ok(width(visible) <= cols);
      const output = renderToString(
        h(
          Box,
          { width: cols + 24 },
          h(
            Box,
            { width: cols, overflow: "hidden" },
            h(Text, { wrap: "truncate" }, row),
          ),
          h(Text, {}, "│ DIFF PANE"),
        ),
        { columns: cols + 24 },
      );
      assert.equal(clean(output), visible.padEnd(cols) + "│ DIFF PANE");
      if (!row.includes("\x1b]8;;")) continue;
      const match = row.match(/\x1b\[96m\x1b\[4m(.+?)\x1b\[24m\x1b\[39m/);
      assert.ok(match, JSON.stringify(row));
      linked += match[1];
      const start = visible.indexOf(match[1]);
      assert.equal(clickedFile(row, start), file);
      assert.equal(clickedFile(row, start + match[1].length), undefined);
    }
    assert.equal(linked, label);
  }
  assert.doesNotMatch(linkMarkdown("[missing](missing-file.md)"), /\x1b/);
});

test("sessionPrefix approval does not bypass unsafe flag checks", () => {
  const guard = createPermissionGuard({ approvals: [] }, noop);
  const taskRules = new Set();
  const safeSort = scopedApproval("cmd:sort foo.txt", { guard, taskRules });
  assert.equal(safeSort.accept(3), true);
  assert.equal(
    scopedApproval("cmd:sort bar.txt", { guard, taskRules }).allowed,
    true,
  );
  assert.equal(
    scopedApproval("cmd:sort -o /etc/cron.d/pwn foo.txt", { guard, taskRules })
      .allowed,
    false,
  );

  const safeDiff = scopedApproval("cmd:git diff", { guard, taskRules });
  assert.equal(safeDiff.accept(3), true);
  assert.equal(
    scopedApproval("cmd:git diff HEAD~1", { guard, taskRules }).allowed,
    true,
  );
  assert.equal(
    scopedApproval("cmd:git diff --output=out.patch", { guard, taskRules })
      .allowed,
    false,
  );
  assert.equal(
    scopedApproval("cmd:git diff --ext-diff", { guard, taskRules }).allowed,
    false,
  );

  const safeBranch = scopedApproval("cmd:git branch --list", {
    guard,
    taskRules,
  });
  assert.equal(safeBranch.accept(3), true);
  assert.equal(
    scopedApproval("cmd:git branch -D main", { guard, taskRules }).allowed,
    false,
  );

  const safeCtags = scopedApproval("cmd:ctags -x src/index.js", {
    guard,
    taskRules,
  });
  assert.equal(safeCtags.accept(3), true);
  assert.equal(
    scopedApproval("cmd:ctags -x -o tags src/index.js", { guard, taskRules })
      .allowed,
    false,
  );

  const safeFind = scopedApproval("cmd:find src -maxdepth 2", {
    guard,
    taskRules,
  });
  assert.equal(safeFind.accept(3), true);
  assert.equal(
    scopedApproval("cmd:find src -name '*.mjs'", { guard, taskRules }).allowed,
    true,
  );
  assert.equal(
    scopedApproval("cmd:find . -exec sh {} ;", { guard, taskRules }).allowed,
    false,
  );
  assert.equal(
    scopedApproval("cmd:find . -delete", { guard, taskRules }).allowed,
    false,
  );
});

test("createPermissionGuard rolls back always approval when save fails", () => {
  const db = { approvals: [] };
  let failed = null;
  const guard = createPermissionGuard(
    db,
    () => {
      throw Error("disk conflict");
    },
    (err) => {
      failed = err;
    },
  );
  guard.grant("cmd:echo ok", "always", new Set());
  assert.equal(failed?.message, "disk conflict");
  assert.equal(guard.isAllowed("cmd:echo ok", new Set()), false);
  assert.deepEqual(db.approvals, []);
});

test("specialists follow the active model, persist custom roles and respect command conflicts", async () => {
  const {openSpecialists,resolveAgents,specialistMenu,parallelProfiles} = await import("../src/ui/specialists.mjs");
  const {prepareFlow} = await import("../src/ui/workflows.mjs");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(),"tria-profiles-"));
  try {
    const library = openSpecialists(dir);
    const db = {flows:{},choices:{codex:"demo"},recent:{}};
    const skills = new Map();
    const menu = {library,db,agent:"codex",skills,add:noop,work:noop,save:noop};
    const seen = [];
    assert.equal(await specialistMenu({...menu,ask:async(q)=>{seen.push(q);return 4;}}),"/senior-qa");
    assert.equal(seen[0].items[0],"+ Create agent");
    await specialistMenu({...menu,arg:"new",ask:answers("smoke","Run smoke tests",0)});
    await assert.rejects(specialistMenu({...menu,arg:"new",ask:answers("agents")}),/unused/);
    db.flows.architect = [];
    skills.set("reviewer","skill");
    const profiles = resolveAgents(openSpecialists(dir),db,"codex",skills);
    assert.equal(profiles.architect,undefined);
    assert.equal(profiles.reviewer,undefined);
    assert.equal(profiles.smoke.model,"demo");
    const {task,team} = parallelProfiles("@smoke @senior-qa Check UI",profiles,skills,{smoke:"Use staging"});
    assert.equal(task,"Check UI");
    assert.match(team.smoke.instruction,/Use staging/);
    assert.throws(()=>parallelProfiles("@unknown Check",profiles,skills));
    const f = fixture();
    f.steps = prepareFlow("senior-qa",[profiles["senior-qa"]],"test",skills);
    await runWorkflow({...f,access:"manual",execute:async (a,m,p,files,sig,emit,role,opts)=>{
      assert.equal(role,"review");
      assert.equal(opts.mode,"plan");
      assert.equal(opts.manualCommands,true);
      assert.match(p,/Senior QA Engineer/);
      return {text:"tested"};
    }});
    assert.equal(f.session.turns[0].text,"tested");
  } finally {
    fs.rmSync(dir,{recursive:true,force:true});
  }
});

test("conditional checks retry the fix with fresh approval and stop at the limit",async()=>{
  const {prepareFlow}=await import("../src/ui/workflows.mjs");
  const {parseWorkflowImport,exportWorkflow}=await import("../src/core/flow-store.mjs");
  const spec=[{a:"codex",instruction:"fix",write:true},{a:"codex",instruction:"test",write:false,after:"retry",retries:1}];
  const {steps}=parseWorkflowImport(exportWorkflow({check:spec},"check"),["codex"]);
  for(const passes of [true,false]){
    const f=fixture();
    let approvals=0, checks=0;
    const result=await runWorkflow({...f,steps:prepareFlow("check",steps,"task",new Map()),access:"edits",
      ask:async spec=>{assert.ok(spec.items.includes("Continue to editing")); approvals++;return 1},
      execute:async(a,m,p,files,sig,emit,role)=>{
        if(role==="code")return {text:"fixed"};
        assert.match(p,/TRIA_PASS/);
        checks++;
        return {text:passes && checks===2?"TRIA_PASS":"TRIA_FAIL"};
      },
    });
    assert.equal(result,passes);
    assert.equal(checks,2);
    assert.equal(approvals,2);
  }
});
test("conditional workflow skips, stops and asks when a check has no verdict",async()=>{
  const {nextAction}=await import("../src/core/conditions.mjs");
  assert.equal(await nextAction("skipPass","TRIA_PASS"),"skip");
  assert.equal(await nextAction("stopFail","TRIA_FAIL"),"stop");
  assert.equal(await nextAction("stopPass","unclear",answers(0)),"stop");
  assert.equal(await nextAction("retry","unclear",answers(2)),"retry");
  assert.equal(await nextAction("ask","",answers(1)),"continue");
});
test("Parallel builder accepts independent tasks and preserves specialist defaults",async()=>{
  const {parallelMenu}=await import("../src/ui/parallel.mjs");
  const profile={a:"codex",model:"demo",effort:"high",write:true,instruction:"fix"};
  const batch=await parallelMenu({arg:"@dev Edit src/app.js",db:{},available:["codex"],skills:new Map(),specialists:{dev:profile},
    ask:answers(0,0,"@dev Test src/app.js",0,1,0)});
  assert.equal(batch.team["Task-2"].task,"Test src/app.js");
  assert.equal(batch.team["Task-1"].effort,"high");
  assert.deepEqual(batch.team["Task-1"].paths,["src/app.js"]);
});

test("Audit Fix Verify preset saves a clean exit and a bounded loop",async()=>{
  const {workflowMenu}=await import("../src/ui/workflows.mjs");
  const {installed}=await import("../src/agents/engines.mjs");
  const prior=installed.splice(0,installed.length,"claude");
  const db={roles:{},choices:{},recent:{},flows:{}};
  try{
    await workflowMenu({db,agent:"claude",work:noop,add:noop,save:noop,start:true,
      ask:async ({title,items,free})=>{
        if(title==="Start with")return items.findIndex(s=>s.includes("Verify"));
        if(free)return "verify-work";
        if(items.includes("Save workflow"))return items.indexOf("Save workflow");
        return 0;
      }});
    assert.deepEqual(db.flows["verify-work"].map(s=>[s.write,s.after,s.retries]),[
      [false,"stopPass",undefined],[true,undefined,undefined],[false,"retry",1],
    ]);
  }finally{installed.splice(0,installed.length,...prior)}
});

test("one Parallel draft offers another task or cancellation without a run option", async () => {
  const {parallelMenu} = await import("../src/ui/parallel.mjs");
  const profile = {a:"codex",model:"test",write:true,instruction:"fix"};
  let sawDraft = false;
  const batch = await parallelMenu({
    arg:"@dev Edit src/app.js",db:{},available:["codex"],skills:new Map(),specialists:{dev:profile},
    ask: async ({title,items}) => {
      if (title === "Use specialist settings?") return 0;
      assert.match(title,/1 drafted/);
      assert.equal(items[0],"+ Add another task");
      assert.ok(!items.includes("Review and run"));
      sawDraft = true;
      return items.indexOf("Cancel");
    }
  });
  assert.ok(sawDraft);
  assert.equal(batch,undefined);
});

test("usage keeps provider totals, cache and session input/output distinct", async () => {
  const { totals, spent, usageReport, promptSize } = await import("../src/core/usage.mjs");
  const turns = [{ a: "agy", usage: {input_tokens: 127684, output_tokens: 27661, total_tokens: 2002873, cached_input_tokens: 9000} }];
  assert.equal(spent(turns), 155345);
  assert.deepEqual(totals(turns), {input:127684,output:27661,total:2002873,cache:9000});
  assert.equal(totals([{usage:{}}]).cache, undefined);
  assert.deepEqual(promptSize("ሀ","abcdሀ"), {request:3,added:4,manual:0});
  const report = usageReport({turns}, [{turns},{turns:[{usage:{input_tokens:1}}]}]);
  assert.match(report,/127,685/);
  assert.match(report,/2,002,873/);
});

test("minimal agy uses a separate launch option and budget can stop the next step", async () => {
  const { acpArgs } = await import("../src/agents/agy-turn.mjs");
  assert.deepEqual(acpArgs("plan",true), [...acpArgs("plan"),"--include-default-customizations=false"]);
  const f = fixture();
  f.steps = [{a:"agy",role:"chat",model:"demo"}];
  f.leanAgy = true;
  f.budget = 100;
  f.ask = answers(0);
  let calls = 0;
  f.execute = async (a,m,p,files,sig,emit,r,opts) => {
    calls++;
    assert.equal(opts.leanAgy,true);
    return {text:"ok",a,usage:{input_tokens:70,output_tokens:10}};
  };
  await runWorkflow(f);
  assert.equal(f.session.turns[0].promptSize.request,4);
  assert.equal(await runWorkflow(f),false);
  assert.equal(calls,1);
});

test("folding preserves the full paste including the middle", async () => {
  const { pasteBlock, expand, display } = await import("../src/ui/pastes.mjs");
  assert.equal(pasteBlock("short"), null);
  const raw = "ሰላም\n" + "a".repeat(55000) + "\nmiddle\n" + "b".repeat(3000) + "\nend";
  const block = pasteBlock(raw.replaceAll("\n","\r\n"));
  const parts = ["Q ", block, " done"];
  assert.equal(display(parts), "Q [Pasted 5 lines] done");
  assert.equal(expand(parts), "Q " + raw + " done");
});

test("fresh chat after /clear gets the tree again without resuming the old thread", async () => {
  const f = fixture();
  f.steps = [{ a: "agy", role: "chat", model: "demo" }];
  const prompts = [];
  const ids = [];
  f.execute = async (a, model, prompt, files, signal, stream, role, { id }) => {
    ids.push(id);
    prompts.push(prompt);
    return { a, text: "ok", nativeId: "thread" };
  };
  await runWorkflow(f);
  await runWorkflow(f);
  const fresh = fixture();
  fresh.execute = f.execute;
  fresh.steps = f.steps;
  await runWorkflow(fresh);
  assert.deepEqual(ids, [undefined, "thread", undefined]);
  assert.match(prompts[2], /Project tree:\n\./);
  assert.match(prompts[0], /Project tree:\n\./);
  assert.doesNotMatch(prompts[1], /Project tree:/);
});

test("audit fixes: readCommand --flag=path, hasBlockedPath symlink/~/ and .tria-cli, claudeRoute apiKeyHelper", async () => {
  const { readCommand, hasBlockedPath } = await import(
    "../src/agents/interaction.mjs"
  );
  const { claudeRoute, gatewayConfigured } = await import(
    "../src/agents/profiles.mjs"
  );
  const { policy } = await import("../src/core/project.mjs");

  const origCwd = process.cwd();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "tria-audit-"));
  try {
    process.chdir(dir);
    fs.writeFileSync("a.js", "a\n");
    fs.writeFileSync(".env", "SECRET=1\n");
    assert.equal(readCommand("diff --from-file=.env a.js"), false);
    assert.equal(readCommand("diff --to-file=~/.ssh/id_rsa a.js"), false);
    assert.equal(readCommand("diff a.js a.js"), true);

    assert.equal(policy().blocked(path.join(os.homedir(), ".tria-cli", "state.json")), true);
    assert.equal(hasBlockedPath({ file_path: "~/.tria-cli/state.json" }), true);
    const link = path.join(dir, "innocent.txt");
    fs.symlinkSync(path.join(dir, ".env"), link);
    assert.equal(hasBlockedPath({ file_path: link }), true);
    assert.equal(readCommand("cat innocent.txt"), false);

    fs.mkdirSync(".claude", { recursive: true });
    fs.writeFileSync(
      path.join(".claude", "settings.json"),
      JSON.stringify({ apiKeyHelper: "echo hi" }),
    );
    assert.equal(
      claudeRoute(),
      "project apiKeyHelper (executes local command)",
    );
    assert.equal(gatewayConfigured(), false);
  } finally {
    process.chdir(origCwd);
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("provider accounts distinguish active, signed out and unverifiable CLI sessions", async () => {
  const {authState,logoutProvider}=await import("../src/agents/auth-state.mjs");
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),"tria-accounts-"));
  const old=process.env.PATH;
  try {
    for(const id of ["codex","agy"])fixtureProgram(path.join(dir,id),"process.exit(1)");
    process.env.PATH=dir;
    const reply=(stdout)=>({stdout,stderr:""});
    const signedOut=async()=>reply("Not logged in");
    assert.equal((await authState("codex",signedOut)).status,"out");
    await assert.rejects(logoutProvider("codex",signedOut),/Refresh/);
    const failed=async()=>{throw Error("connection failed")};
    assert.equal((await authState("codex",failed)).status,"unknown");
    const calls=[];
    const agy=async(a,args)=>{
      assert.equal(a,"agy");
      const cmd=args.join(" ");
      calls.push(cmd);
      if(cmd==="--help")return reply("  login Sign in\n  logout Sign out");
      if(cmd==="login --help")return reply("--status");
      if(cmd==="logout")return reply("");
      assert.equal(cmd,"login --status");
      if(calls.includes("logout"))throw Object.assign(Error("not signed in"),{code:1});
      return reply("secret-account-description");
    };
    const status=await authState("agy",agy);
    assert.equal(status.canLogout,true);
    assert.ok(!JSON.stringify(status).includes("secret-account-description"));
    assert.ok(!calls.includes("logout"));
    assert.equal((await logoutProvider("agy",agy)).status,"out");
    assert.equal(calls.filter(c=>c==="logout").length,1);
  } finally {
    process.env.PATH=old;
    fs.rmSync(dir,{recursive:true,force:true});
  }
});

test("desktop text attachments reach the prompt as data and aren't sent as images",async t=>{
  const {desktopAttachment}=await import("../src/core/media.mjs");
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),"tria-upload-"));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const file=path.join(dir,"report.md");
  fs.writeFileSync(file,"# Attached report");
  const f=fixture();
  f.steps=[stage("plan")];
  f.files=[desktopAttachment(file)];
  let called=false;
  f.execute=async(a,m,prompt,media)=>{
    assert.match(prompt,/Attached report/);
    assert.match(prompt,/report\.md/);
    assert.deepEqual(media,[]);
    called=true;
    return {text:"ok"};
  };
  await runWorkflow({...f,checkpoint:async()=>"hold"});
  assert.ok(called);
  fs.writeFileSync(file,Buffer.from([0,1,2]));
  assert.throws(()=>desktopAttachment(file));
  const secret=path.join(dir,".env");
  fs.writeFileSync(secret,"secret");
  assert.throws(()=>desktopAttachment(secret),/Excluded/);
});
