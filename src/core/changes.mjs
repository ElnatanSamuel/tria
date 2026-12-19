import fs from "node:fs";
import path from "node:path";
import { watchChanges } from "../agents/activity.mjs";
import { inspect, writeAtomic } from "../agents/manual.mjs";

const memory = new WeakMap();
export function beginChanges(session, task) {
  const edits = [];
  const finish = watchChanges((change) => edits.push(change), {
    snapshot: true,
  });
  return () => {
    finish();
    if (!edits.length) return false;
    const turns = memory.get(session) || [];
    const at = Date.now();
    turns.unshift({ at, task, edits });
    memory.set(session, turns.slice(0, 8));
    (session.changes ??= []).unshift({
      at,
      task: task.slice(0, 80),
      files: edits.map((e) => e.detail),
    });
    return true;
  };
}
export async function undo(session, ask) {
  const turns = memory.get(session)?.filter((t) => t.edits.length);
  if (!turns?.length)
    return "No reversible text changes in this run. See /changes.";
  const turn =
    turns[
      await ask({
        title: "Choose a turn",
        items: turns.map(
          (t) =>
            new Date(t.at).toLocaleTimeString() + " · " + t.task.slice(0, 55),
        ),
      })
    ];
  if (!turn) return "Cancelled.";
  const edit =
    turn.edits[
      await ask({
        title: "Choose a file to restore",
        items: turn.edits.map((e) => e.detail),
      })
    ];
  if (!edit) return "Cancelled.";
  const { detail: file, before, after, mode } = edit;
  if (inspect(file) !== after)
    throw Error("File changed since this turn. Restore cancelled.");
  const details = [
    ...(after === null ? [] : after.split("\n").map((l) => "- " + l)),
    ...(before === null ? [] : before.split("\n").map((l) => "+ " + l)),
  ].join("\n");
  if (
    (await ask({
      title: (before === null ? "Remove " : "Restore ") + file + "?",
      details,
      items: ["Cancel", "Undo this file"],
    })) !== 1
  )
    return "Cancelled.";
  if (inspect(file) !== after) throw Error("File changed during confirmation.");
  if (before === null) fs.unlinkSync(file);
  else if (after === null) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, before, { flag: "wx", mode });
    if (mode) fs.chmodSync(file, mode & 0o777);
  } else {
    writeAtomic(file, before, mode);
  }
  turn.edits.splice(turn.edits.indexOf(edit), 1);
  return "Undid changes to " + file;
}
