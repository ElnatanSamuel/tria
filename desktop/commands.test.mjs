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
    const proc = spawn(
      process.env.TRIA_NODE || process.execPath,
      [
        process.env.TRIA_WORKER ||
          fileURLToPath(new URL("./worker.mjs", import.meta.url)),
      ],
      {
        cwd: dir,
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
        if (["state", "progress"].includes(state.type)) {
          snapshot = { ...snapshot, ...state };
          if (check(snapshot)) return snapshot;
        }
      }
    }
    const cmd = (text) => send({ type: "send", text });
    const ask = async () => (await wait((s) => s.question)).question;
    const pick = (q, value) => send({ type: "answer", id: q.id, value });
    assert.equal((await wait(() => true)).mode, "manual");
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
    assert.match(
      (await wait((s) => s.log.at(-1)?.title === "Settings saved")).log.at(-1)
        .body,
      /off/i,
    );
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
    const cleared = await wait((s) => s.log.at(-1)?.title === "Fresh chat");
    assert.equal(cleared.current, -1);
    assert.equal(cleared.changes.length, 0);
    send({ type: "resume", index: 0 });
    await wait((s) =>
      s.log.some((entry) => entry.body === "Fixture completed"),
    );
  },
);
