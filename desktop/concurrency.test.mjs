import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { desktopHistory } from "../src/core/desktop-history.mjs";
import { createHash } from "node:crypto";

function project(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "tria-workers-"));
  t.after(() => fs.rmSync(dir, { force: true, recursive: true }));
  const file = path.join(dir, "history.json");
  const read = () => JSON.parse(fs.readFileSync(file, "utf8"));
  const open = () => {
    const raw = fs.existsSync(file) ? fs.readFileSync(file, "utf8") : null;
    const db = raw ? JSON.parse(raw) : { sessions: [] };
    const save = desktopHistory(
      file,
      db,
      raw && createHash("sha256").update(raw).digest("hex"),
    );
    return { db, save };
  };
  return { open, read, file };
}

test("Independent new chats and updates survive interleaved saves", (t) => {
  const { open, read } = project(t);
  const a = open(),
    b = open();
  const first = { turns: ["same"] },
    second = { turns: ["same"] };
  a.db.sessions.push(first);
  b.db.sessions.push(second);
  a.save();
  b.save();
  first.turns.push("A");
  a.save();
  second.turns.push("B");
  b.save();
  assert.deepEqual(
    read()
      .sessions.map((s) => s.turns[1])
      .sort(),
    ["A", "B"],
  );
  assert.ok(a.db.sessions.includes(first));
  assert.ok(b.db.sessions.includes(second));
});

test("A sibling cannot overwrite edits to the same chat or revive a deletion", (t) => {
  const { open, file, read } = project(t);
  fs.writeFileSync(
    file,
    JSON.stringify({ sessions: [{ turns: [] }, { turns: [] }] }),
  );
  const a = open(),
    b = open(),
    c = open();
  a.db.sessions.shift();
  a.save();
  b.db.sessions[1].turns.push("saved");
  b.save();
  c.db.sessions[1].turns.push("conflict");
  assert.throws(c.save, /changed in another window/);
  assert.deepEqual(
    read().sessions.map((s) => s.turns),
    [["saved"]],
  );
});

test("Refreshing a sibling keeps the current live session and unsaved input", (t) => {
  const { open, file, read } = project(t);
  fs.writeFileSync(file, JSON.stringify({ sessions: [{ turns: ["A"] }] }));
  const a = open(),
    b = open();
  const current = a.db.sessions[0];
  current.inputs = ["still running"];
  b.db.sessions.unshift({ turns: ["B"] });
  b.save();
  assert.ok(a.save.refresh(current));
  assert.equal(a.db.sessions[1], current);
  a.save();
  assert.deepEqual(read().sessions[1].inputs, ["still running"]);
});
