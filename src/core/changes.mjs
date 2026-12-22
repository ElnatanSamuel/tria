import fs from "node:fs";
import path from "node:path";
import { watchChanges } from "../agents/activity.mjs";
import { inspect, writeAtomic } from "../agents/manual.mjs";

import { structuredPatch } from "diff";
import { policy } from "./project.mjs";

const memory = new WeakMap();
// Keep text in memory only. Older resumed chats retain their path history.
const panels = new WeakMap();
function panel(session) {
  if (!panels.has(session)) {
    const entries = new Map();
    for (const group of session.changes || [])
      for (const file of group.files)
        entries.set(file, { path: file, status: "·" });
    panels.set(session, entries);
  }
  return panels.get(session);
}

function recordFile(session, { detail: file, before, after }) {
  const files = panel(session);
  const prior = files.get(file);
  if (prior && "before" in prior) before = prior.before;
  if (before === after) {
    files.delete(file);
    return;
  }
  const patch = structuredPatch(file, file, before ?? "", after ?? "", "", "", {
    context: 2,
    timeout: 60,
  });
  const lines = (patch?.hunks || []).flatMap((h) => [
    "@@ -" +
      h.oldStart +
      "," +
      h.oldLines +
      " +" +
      h.newStart +
      "," +
      h.newLines +
      " @@",
    ...h.lines,
  ]);
  files.set(file, {
    before,
    path: file,
    status: before === null ? "A" : after === null ? "D" : "M",
    added: lines.filter((l) => l.startsWith("+")).length,
    removed: lines.filter((l) => l.startsWith("-")).length,
    diff: lines.join("\n"),
  });
}

export function sessionFiles(session) {
  const { blocked } = policy();
  return Array.from(panel(session).values()).filter(
    (entry) => !blocked(entry.path),
  );
}
export function beginChanges(session, task) {
  const edits = [];
  const finish = watchChanges((change) => edits.push(change), {
    snapshot: true,
  });
  return () => {
    finish();
    if (!edits.length) return false;
    for (const edit of edits) recordFile(session, edit);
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
export async function undo(session, ask, revertPath) {
  const turns = memory.get(session)?.filter((t) => t.edits.length);
  if (!turns?.length)
    return "No reversible text changes in this run. See /changes.";
  let turn, edit;
  if (revertPath !== undefined) {
    const entry = panel(session).get(revertPath);
    if (!entry || !("before" in entry))
      throw Error("No saved version in this run.");
    const history = turns.flatMap((t) =>
      t.edits.filter((e) => e.detail === revertPath),
    );
    if (
      !history.length ||
      history.at(-1).before !== entry.before ||
      history.some((e, i) => i && e.after !== history[i - 1].before)
    )
      throw Error(
        "The edit history is incomplete. Use Undo to review individual changes.",
      );
    edit = { ...history.at(-1), after: history[0].after };
  } else {
    turn =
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
    edit =
      turn.edits[
        await ask({
          title: "Choose a file to restore",
          items: turn.edits.map((e) => e.detail),
        })
      ];
  }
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
      items: ["Cancel", revertPath ? "Revert file" : "Undo this file"],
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
  recordFile(session, { detail: file, before: after, after: before });
  if (revertPath) {
    for (const t of turns) t.edits = t.edits.filter((e) => e.detail !== file);
    return "Reverted " + file;
  }
  turn.edits.splice(turn.edits.indexOf(edit), 1);
  return "Undid changes to " + file;
}
