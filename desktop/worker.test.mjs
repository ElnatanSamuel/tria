import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createInterface } from "node:readline";
import { once } from "node:events";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
const script =
  process.env.TRIA_WORKER ||
  fileURLToPath(new URL("./worker.mjs", import.meta.url));
for (const outcome of ["approve", "deny", "cancel"]) {
  test("Manual workflow · " + outcome, { timeout: 15000 }, async (t) => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "tria test "));
    const proc = spawn(
      process.env.TRIA_NODE || process.execPath,
      [script, "--demo"],
      {
        cwd: dir,
        env: {
          ...process.env,
          HOME: dir,
          USERPROFILE: dir,
          TMPDIR: dir,
          TMP: dir,
          TEMP: dir,
        },
        stdio: ["pipe", "pipe", "inherit"],
      },
    );
    t.after(() => {
      proc.kill();
      fs.rmSync(dir, { recursive: true, force: true });
    });
    const output = createInterface({ input: proc.stdout })[
      Symbol.asyncIterator
    ]();
    const send = (m) => proc.stdin.write(JSON.stringify(m) + "\n");
    let seq = 0;
    const events = [];
    async function until(type) {
      while (true) {
        const { value, done } = await output.next();
        assert.ok(!done, "unexpected exit");
        const e = JSON.parse(value);
        assert.equal(e.seq, ++seq);
        events.push(e);
        if (e.type === type) return e;
        if (e.type === "idle") assert.fail(JSON.stringify(events));
      }
    }
    const ready = await until("ready");
    assert.equal(ready.protocol, 1);
    const file = path.join(
      dir,
      fs.readdirSync(dir).find((f) => f.startsWith("tria-demo-")),
      "auth.ts",
    );
    const original = fs.readFileSync(file, "utf8");
    send({
      type: "start",
      agent: "demo",
      model: "",
      workflow: true,
      text: "Add Google",
      mode: "manual",
    });
    const plan = await until("approval");
    assert.equal(plan.items[1], "Approve plan");
    send({ type: "answer", id: plan.id, value: 1 });
    const edit = await until("approval");
    assert.equal(edit.items[1], "Apply once");
    assert.equal(fs.readFileSync(file, "utf8"), original);
    send({ type: "answer", id: plan.id, value: 1 });
    if (outcome === "cancel") send({ type: "stop" });
    send({ type: "answer", id: edit.id, value: outcome === "deny" ? 0 : 1 });
    await until("idle");
    const contents = fs.readFileSync(file, "utf8");
    if (outcome === "approve") {
      assert.match(contents, /google/);
      assert.ok(
        events.some(
          (e) => e.step?.approved && e.step.lines.join("").includes("google"),
        ),
      );
    } else assert.equal(contents, original);
    if (outcome !== "cancel")
      assert.ok(events.some((e) => e.role === "review"));
    proc.stdin.end();
    await once(proc, "exit");
    assert.ok(!fs.existsSync(file));
  });
}
