import "./test-sandbox.mjs";
import test from "node:test";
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
} from "../src/agents/interaction.mjs";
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
    process.env.PATH = dir + ":" + old;
    for (const agent of ["codex", "claude"]) {
      fs.writeFileSync(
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
        { mode: 0o700 },
      );
      const result = await run(
        agent,
        "",
        "test",
        [],
        AbortSignal.timeout(4000),
        noop,
        "chat",
        { mode: "manual", effort: "high", id: "known", ask: answers("Ada") },
      );
      assert.equal(result.text, "OK");
      assert.equal(result.nativeId, "known");
    }
  } finally {
    process.env.PATH = old;
    fs.rmSync(dir, { recursive: true, force: true });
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
    fs.writeFileSync(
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
      { mode: 0o700 },
    );
    process.env.PATH = dir + ":" + old;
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
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
test("Antigravity macOS plan keeps the server under the project write guard", async () => {
  const { agyLaunch } = await import("../src/agents/activity.mjs");
  const args = cliFlags("agy", "plan");
  const [bin, argv] = agyLaunch(args, "plan", "darwin");
  assert.equal(bin, "/usr/bin/sandbox-exec");
  assert.match(argv[1], /deny file-write/);
  assert.deepEqual(argv.slice(2), ["agy", "--no-server", "--mode", "plan"]);
  assert.deepEqual(agyLaunch([], "manual", "darwin"), ["agy", []]);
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
    process.env.PATH = dir + ":" + old;
    process.env.ANTHROPIC_BASE_URL = "http://localhost:8765";
    for (const a of ["claude", "free", "gemini", "codex"]) {
      const file = a + ".txt";
      fs.writeFileSync(file, "old\n");
      fs.writeFileSync(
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
  send({type:"result",result:"DONE"});
}
`,
        { mode: 0o700 },
      );
      const events = [];
      await run(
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
    fs.rmSync(dir, { recursive: true, force: true });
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
    fs.symlinkSync(real, link);
    fs.writeFileSync(path.join(real, "ok.txt"), "hello");
    process.chdir(link);
    assert.equal(inspect("ok.txt"), "hello");
  } finally {
    process.chdir(old);
    fs.rmSync(base, { recursive: true, force: true });
  }
});
test("undo restores only the chosen file and refuses subsequent edits", async () => {
  const { beginChanges, undo } = await import("../src/core/changes.mjs");
  const session = {};
  fs.writeFileSync("restore.txt", "original");
  const finish = beginChanges(session, "task");
  fs.writeFileSync("restore.txt", "updated");
  fs.writeFileSync("another.txt", "added");
  finish();
  assert.ok(session.changes[0].files.includes("another.txt"));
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
    fs.writeFileSync(
      path.join(dir, "claude"),
      "#!/usr/bin/env node\nfor(const event of " +
        JSON.stringify(events) +
        ")console.log(JSON.stringify(event));",
      { mode: 0o700 },
    );
    process.env.PATH = dir + ":" + old;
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
    fs.rmSync(dir, { recursive: true, force: true });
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
