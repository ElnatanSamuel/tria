import { powershell, psArgs } from "../core/desktop.mjs";
import { execFileSync } from "node:child_process";
import { stripVTControlCharacters } from "node:util";

export function copyText(session, kind = "answer", latestQuestion) {
  const turns = session.turns.filter((t) => t.role !== "improve");
  const last = turns.at(-1);
  if (kind === "question")
    return latestQuestion || session.inputs?.at(-1) || last?.q;
  if (kind === "answer") return last?.text;
  if (kind !== "all")
    throw Error("Use /copy answer, /copy question or /copy all.");
  const lines = [];
  let previous;
  for (const t of turns) {
    if (
      !previous ||
      previous.q !== t.q ||
      t.role === "chat" ||
      t.role === "plan"
    )
      lines.push("You\n" + t.q);
    lines.push(
      [t.workflowStep, t.a, t.model].filter(Boolean).join(" · ") +
        "\n" +
        t.text,
    );
    previous = t;
  }
  return lines.join("\n\n");
}

export function copyToClipboard(value, run = execFileSync) {
  if (!value) throw Error("Nothing to copy yet.");
  const input = stripVTControlCharacters(value);
  const tools =
    process.platform === "darwin"
      ? [["/usr/bin/pbcopy"]]
      : process.platform === "win32"
        ? [
            [
              powershell,
              ...psArgs(
                "[Console]::InputEncoding=[System.Text.Encoding]::UTF8; Set-Clipboard -Value ([Console]::In.ReadToEnd())",
              ),
            ],
          ]
        : [
            ["wl-copy"],
            ["xclip", "-selection", "clipboard"],
            ["xsel", "--clipboard", "--input"],
          ];
  for (const [bin, ...args] of tools) {
    try {
      run(bin, args, {
        input,
        stdio: ["pipe", "ignore", "ignore"],
        timeout: 3000,
      });
      return;
    } catch {}
  }
  throw Error(
    "Clipboard unavailable. Drag to select and use the terminal’s Copy command.",
  );
}
export const mouseMode = (enabled) =>
  enabled
    ? "\x1b[?1000h\x1b[?1002h\x1b[?1006h"
    : "\x1b[?1000l\x1b[?1002l\x1b[?1003l\x1b[?1006l";

export const enterChat =
  "\x1b[?1049h" + mouseMode(true) + "\x1b[?1007h\x1b[2J\x1b[H";
export const leaveChat = mouseMode(false) + "\x1b[?1007l\x1b[?25h\x1b[?1049l";
