import { fixtureProgram } from "../tests/fixture.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createInterface } from "node:readline";
import { once } from "node:events";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { settingsCommands, slashMatches } from "../src/core/commands.mjs";

test(
  "Shared tools, stale approval rejection, workflow creation and permissions",
  { timeout: 12000 },
  async (t) => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "tria desktop "));
    fixtureProgram(
      path.join(dir, "codex"),
      `
      const send=msg=>console.log(JSON.stringify(msg));
      require("node:readline").createInterface({input:process.stdin}).on("line",line=>{
        const m=JSON.parse(line);
        if(m.method==="initialize")send({id:m.id,result:{}});
        if(m.method==="thread/start"){
          if(m.params.sandbox!=="read-only")throw Error("Expected plan sandbox");
          send({id:m.id,result:{thread:{id:"sample"},sandbox:{type:"readOnly"}}});
        }
        if(m.method==="turn/start")send({id:55,method:"item/tool/requestUserInput",params:{questions:[{id:"q",question:"Test question?"}]}});
        if(m.id===55&&m.result.answers.q.answers[0]==="Test answer"){
          send({method:"item/completed",params:{item:{type:"agentMessage",text:"Fixture completed"}}});
          send({method:"turn/completed",params:{turn:{status:"completed"}}});
        }
      });
    `,
    );
    const local = path.join(dir, "Local chats");
    fs.mkdirSync(local);
    const proc = spawn(
      process.env.TRIA_NODE || process.execPath,
      [
        process.env.TRIA_WORKER ||
          fileURLToPath(new URL("./worker.mjs", import.meta.url)),
        "--desktop-worker",
        "--local-chat",
      ],
      {
        cwd: local,
        env: {
          ...process.env,
          HOME: dir,
          USERPROFILE: dir,
          PATH: dir + path.delimiter + process.env.PATH,
        },
        stdio: ["pipe", "pipe", "inherit"],
      },
    );
    t.after(async () => {
      if (proc.exitCode === null) {
        proc.stdin.end();
        await once(proc, "exit");
      }
      fs.rmSync(dir, { recursive: true, force: true });
    });
    const reader = createInterface({ input: proc.stdout })[
      Symbol.asyncIterator
    ]();
    const send = (m) => proc.stdin.write(JSON.stringify(m) + "\n");
    let snapshot = {};
    async function wait(check) {
      for (;;) {
        const line = await reader.next();
        assert.ok(!line.done, "Worker ended");
        const state = JSON.parse(line.value);
        if (state.type === "error") throw Error(state.text);
        if (state.type === "notice" && check({...snapshot, notice:state.text})) return {...snapshot, notice:state.text};
        if (["state", "progress"].includes(state.type)) {
          snapshot = { ...snapshot, ...state };
          if (check(snapshot)) return snapshot;
        }
      }
    }
    const cmd = (text) => send({ type: "send", text });
    const ask = async () => (await wait((s) => s.question)).question;
    const pick = (q, value) => send({ type: "answer", id: q.id, value });
    const initial = await wait(() => true);
    assert.equal(initial.mode, "manual");
    assert.equal(initial.local, true);
    const [first] = fs.readdirSync(path.join(dir, "Chat files"));
    cmd("/settings");
    let q = await ask();
    for (const key of Object.keys(settingsCommands))
      assert.ok(
        q.items.some((x) => x.trim().split(/\s/)[0] === "/" + key),
        key,
      );
    pick(
      q,
      q.items.findIndex((x) => x.startsWith("/improve")),
    );
    const improve = await ask();
    assert.match(improve.title, /Prompt improvement/);
    pick(q, 3);
    pick(improve, 1);
    const savedSetting = await wait((s) => /off/i.test(s.notice || ""));
    assert.ok(!savedSetting.log.some(entry=>entry.title==="Settings saved"));
    cmd("/workflow");
    q = await ask();
    assert.match(q.title, /Workflows/);
    pick(q, 0);
    q = await ask();
    assert.match(q.title, /Start with/);
    pick(q, 0);
    q = await ask();
    assert.ok(q.free);
    pick(q, "qa-check");
    q = await ask();
    pick(q, 0);
    q = await ask();
    const agent = q.items.findIndex((x) => x.includes("senior-qa"));
    assert.ok(agent >= 0);
    pick(q, agent);
    q = await ask();
    pick(q, q.items.indexOf("Save workflow"));
    const saved = await wait((s) => s.extras.includes("qa-check"));
    assert.deepEqual(slashMatches("/qa", {}, saved.extras), ["qa-check"]);
    cmd("/mode plan");
    await wait((s) => s.mode === "plan");
    cmd("/mode full");
    const full = await ask();
    assert.match(full.title, /Bypass/);
    pick(full, null);
    await wait((s) => !s.question && s.mode === "plan");
    cmd("/usage local");
    q = await ask();
    assert.match(q.title, /Usage/);
    assert.ok(q.details.length > 20);
    pick(q, 0);
    await wait((s) => !s.question);
    cmd("Check this project");
    const pending = await wait(
      (s) => s.question || s.log.at(-1)?.title === "Request failed",
    );
    assert.ok(pending.question?.free, pending.log.at(-1)?.body);
    pick(pending.question, "Test answer");
    await wait(
      (s) =>
        !s.busy && s.log.some((entry) => entry.body === "Fixture completed"),
    );
    cmd("/clear");
    const cleared = await wait((s) => !s.log.length && s.current === -1);
    const folders = fs.readdirSync(path.join(dir, "Chat files"));
    assert.equal(folders.length, 2);
    assert.ok(folders.includes(first));
    assert.equal(cleared.current, -1);
    assert.equal(cleared.changes.length, 0);
    send({ type: "resume", index: 0 });
    await wait((s) =>
      s.log.some((entry) => entry.body === "Fixture completed"),
    );
  },
);

test("RTK detection checks each provider's own hook and respects custom homes", async t => {
  const {rtkConnections} = await import("../src/ui/rtk-status.mjs");
  const home=fs.mkdtempSync(path.join(os.tmpdir(),"tria-rtk-"));
  t.after(()=>fs.rmSync(home,{recursive:true,force:true}));
  const env={CODEX_HOME:path.join(home,"custom")};
  function hook(file,command,event="PreToolUse",disabled=false){
    const dest=path.join(home,file);
    fs.mkdirSync(path.dirname(dest),{recursive:true});
    fs.writeFileSync(dest,JSON.stringify({disableAllHooks:disabled,hooks:{[event]:[{hooks:[{command}]}]}}));
  }
  hook("custom/hooks.json","rtk hook codex");
  hook(".claude/settings.json","rtk hook claude");
  const agyFile=".gemini/config/plugins/rtk/hooks.json";
  hook(agyFile,"rtk hook antigravity");
  const nested=JSON.parse(fs.readFileSync(path.join(home,agyFile))).hooks;
  fs.writeFileSync(path.join(home,agyFile),JSON.stringify({"rtk-rewrite":{enabled:true,...nested}}));
  hook(".gemini/settings.json","/test/rtk-hook-gemini.sh","BeforeTool");
  assert.deepEqual(rtkConnections(home,env),["codex","claude","agy","gemini"]);
  hook(".claude/settings.json","rtk hook claude","PreToolUse",true);
  hook(".gemini/config/plugins/rtk/hooks.json","rtk hook claude");
  assert.deepEqual(rtkConnections(home,{}),["gemini"]);
});

test("Studio security guards reject unsafe model/effort, plan-mode MCP edits, busy revokes/rules, and outside links", async (t) => {
  const { handleStudioAction } = await import("../src/ui/studio.mjs");
  const { openEditor } = await import("../src/ui/links.mjs");
  const results = [];
  const call = async (msg, overrides = {}) => {
    await handleStudioAction(
      { id: results.length + 1, ...msg },
      {
        db: { choices: {}, efforts: {}, recent: {}, roles: {}, flows: {}, sessions: [] },
        library: { flows: {}, refresh() {}, save() {} },
        agent: "codex",
        access: "plan",
        busy: false,
        loadedSkills: new Map(),
        installed: ["codex"],
        session: { turns: [], notes: "", pins: [] },
        permissionGuard: { revoke() {}, clearAll() {}, grant() {}, list: () => ({ session: [], always: [] }) },
        safeSave() {},
        save() {},
        rememberChoice() {},
        changeMode() {},
        switchTo() {},
        setAuto() {},
        refreshFlows() {},
        redraw() {},
        emitResult: (r) => results.push(r),
        emitStudio() {},
        ...overrides,
      },
    );
    return results.at(-1);
  };

  let res = await call({ action: "settings.update", patch: { model: "--yolo" } });
  assert.equal(res.ok, false);
  assert.match(res.error, /Invalid model ID/);

  res = await call({ action: "settings.update", patch: { model: "ok-model", effort: "123!" } });
  assert.equal(res.ok, false);
  assert.match(res.error, /Invalid effort/);

  res = await call({ action: "settings.update", patch: { role: { role: "plan", a: "codex", model: "-bad", effort: "low" } } });
  assert.equal(res.ok, false);
  assert.match(res.error, /Invalid model ID/);

  res = await call({ action: "mcp.add", provider: "codex", name: "docs", url: "https://example.com/mcp" });
  assert.equal(res.ok, false);
  assert.match(res.error, /Plan mode/);

  res = await call({ action: "mcp.remove", provider: "codex", name: "docs" });
  assert.equal(res.ok, false);
  assert.match(res.error, /Plan mode/);

  res = await call({ action: "approvals.revoke", scope: "session", key: "cmd:ls" }, { access: "manual", busy: true });
  assert.equal(res.ok, false);
  assert.match(res.error, /current task/);

  res = await call({ action: "approvals.clear" }, { access: "manual", busy: true });
  assert.equal(res.ok, false);
  assert.match(res.error, /current task/);

  res = await call({ action: "rule.write", name: "TRIA.md", content: "hi", original: null }, { access: "manual", busy: true });
  assert.equal(res.ok, false);
  assert.match(res.error, /Finish the task/);

  const outsideDir = fs.mkdtempSync(path.join(os.tmpdir(), "tria-outside-"));
  const outsideFile = path.join(outsideDir, "note.txt");
  fs.writeFileSync(outsideFile, "hello");
  t.after(() => fs.rmSync(outsideDir, { recursive: true, force: true }));
  await assert.rejects(() => openEditor(outsideFile), /outside the current workspace/);
});
