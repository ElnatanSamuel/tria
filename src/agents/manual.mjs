import fs from "node:fs";
import path from "node:path";
import { policy } from "../core/project.mjs";

export const manualPrompt = `
Manual approval mode. Inspect read-only. Do not write or use side-effecting tools.
For requested changes, return a short explanation followed by one fenced tria-edit
JSON block per proposed update. Tria will ask the user and perform each accepted edit.
Example:
\x60\x60\x60tria-edit
{"path":"src/example.js","before":"exact unique existing text","after":"replacement text"}
\x60\x60\x60
Use project-relative paths. For a new file use before:null and full contents in after.
Use an empty after string to remove a snippet. For complex edits use {"path":"file","edits":[{"before":"exact","after":"replacement"}]} with sequential replacements. For rename use {"path":"old","renameTo":"new"}. For file deletion use {"path":"file","delete":true}. Return a literal tria-edit block even when your CLI describes itself as being in plan mode. This is a proposal only. Do not claim edits were applied.`;

export function writeAtomic(file, content, mode) {
  const temp = path.join(
    path.dirname(file),
    ".tria-tmp-" + process.pid + "-" + crypto.randomUUID(),
  );
  fs.writeFileSync(temp, content, {
    flag: "wx",
    ...(mode === undefined ? {} : { mode }),
  });
  try {
    if (mode !== undefined) fs.chmodSync(temp, mode & 0o777);
    fs.renameSync(temp, file);
  } catch (err) {
    fs.rmSync(temp, { force: true });
    throw err;
  }
}

export function inspect(file) {
  const root = process.cwd();
  const realRoot = fs.realpathSync(root);
  if (
    typeof file !== "string" ||
    !file ||
    /[\x00-\x1f]/.test(file) ||
    (process.platform === "win32" &&
      (file.includes(":") ||
        file
          .split(/[\\/]/)
          .some(
            (part) =>
              /[. ]$/.test(part) ||
              /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(part),
          ))) ||
    path.isAbsolute(file) ||
    file.split(/[\\/]/).some((x) => !x || x === "." || x === "..")
  )
    throw Error("Invalid project path.");
  const absolute = path.resolve(file);
  const rel = path.relative(root, absolute);
  if (
    !rel ||
    rel.startsWith("..") ||
    path.isAbsolute(rel) ||
    policy().blocked(file)
  )
    throw Error("Outside project or excluded.");
  let parent = path.dirname(absolute);
  while (!fs.existsSync(parent)) parent = path.dirname(parent);
  const expectedParent = path.join(realRoot, path.relative(root, parent));
  if (fs.realpathSync(parent) !== expectedParent)
    throw Error("Linked directory.");
  const stat = fs.lstatSync(file, { throwIfNoEntry: false });
  if (!stat) return null;
  if (!stat.isFile() || stat.nlink !== 1 || stat.size > 4000000)
    throw Error("Expected a regular text file.");
  const data = fs.readFileSync(file);
  if (data.includes(0) || !Buffer.from(data.toString()).equals(data))
    throw Error("Expected UTF-8 text.");
  return data.toString();
}

export async function approveEdits(result, ask, onStep, signal) {
  const blocks = [
    ...result.text.matchAll(
      /^[ \t]*`{3}tria-edit[ \t]*\r?\n([\s\S]*?)^[ \t]*`{3}[ \t]*\r?$/gim,
    ),
  ];
  if (!blocks.length && result.text.includes("```tria-edit"))
    result.text +=
      "\nIncomplete edit proposal. No files were written. Ask for a smaller edit.";
  const status = [];
  for (const block of blocks) {
    signal.throwIfAborted();
    try {
      const spec = JSON.parse(block[1]);
      const { path: file, renameTo } = spec;
      const original = inspect(file);
      const remove = spec.delete === true;
      if (
        (remove || renameTo) &&
        (original === null ||
          spec.edits ||
          "after" in spec ||
          (remove && renameTo))
      )
        throw Error("Invalid file operation.");
      if (renameTo && inspect(renameTo) !== null)
        throw Error("Rename destination exists.");
      let next = original;
      const lines = [];
      if (remove) {
        next = null;
        lines.push(...original.split("\n").map((x) => "- " + x));
      } else if (renameTo) lines.push("Rename to " + renameTo);
      else {
        for (const { before, after } of spec.edits ?? [spec]) {
          if (
            typeof after !== "string" ||
            after.includes("\0") ||
            (next === null
              ? before !== null
              : typeof before !== "string" ||
                !before ||
                next.indexOf(before) < 0 ||
                next.indexOf(before) !== next.lastIndexOf(before))
          )
            throw Error("Expected an exact unique match or a new file.");
          next = next === null ? after : next.replace(before, () => after);
          if (before !== null)
            lines.push(...before.split("\n").map((x) => "- " + x));
          lines.push(...after.split("\n").map((x) => "+ " + x));
        }
        if (next === original) continue;
        if (Buffer.byteLength(next) > 4000000)
          throw Error("Result exceeds text file limit.");
      }
      const choice = await ask({
        title: remove
          ? "Delete " + file + "?"
          : renameTo
            ? "Rename " + file + " to " + renameTo + "?"
            : "Apply this edit to " + file + "?",
        details: file + "\n" + lines.join("\n"),
        items: ["Deny", "Apply once"],
      });
      signal.throwIfAborted();
      if (choice !== 1) {
        status.push("Denied " + file);
        continue;
      }
      if (inspect(file) !== original)
        throw Error("File changed during approval.");
      if (remove) fs.unlinkSync(file);
      else if (renameTo) {
        if (inspect(renameTo) !== null)
          throw Error("Rename destination changed.");
        fs.mkdirSync(path.dirname(renameTo), { recursive: true });
        try {
          fs.linkSync(file, renameTo);
        } catch (err) {
          if (err?.code !== "EXDEV") throw err;
          fs.copyFileSync(file, renameTo, fs.constants.COPYFILE_EXCL);
        }
        try {
          fs.unlinkSync(file);
        } catch (err) {
          fs.unlinkSync(renameTo);
          throw err;
        }
      } else if (original === null) {
        fs.mkdirSync(path.dirname(file), { recursive: true });
        fs.writeFileSync(file, next, { flag: "wx" });
      } else {
        const st = fs.lstatSync(file);
        if (!st.isFile() || st.nlink !== 1)
          throw Error("File changed during approval.");
        writeAtomic(file, next, st.mode);
      }
      const step = {
        title: remove ? "File removed" : "File changed",
        approved: true,
        detail: renameTo || file,
        lines,
      };
      (result.steps ??= []).push(step);
      onStep?.(step);
      status.push("Applied " + file);
    } catch (e) {
      signal.throwIfAborted();
      if (e.message.startsWith("Cancelled")) throw e;
      status.push("Skipped edit · " + e.message);
    }
  }
  for (const [raw] of blocks) result.text = result.text.replace(raw, "");
  result.text = [result.text.trim(), ...status].filter(Boolean).join("\n");
}
