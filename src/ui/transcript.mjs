import { commandPreview } from "./approval.mjs";
import chalk from "chalk";
import wrap from "wrap-ansi";
import { stripVTControlCharacters as stripAnsi } from "node:util";
import { activityDetail, userMessage } from "./links.mjs";

const verbs = {
  "Reading file": "Read",
  "Running command": "Run",
  "Editing file": "Edit",
  "File changed": "Changed",
  "File removed": "Removed",
  Searching: "Search",
  "Listing directory": "List",
  Skill: "Skill",
};

export function transcript({
  log,
  live,
  steps,
  expanded,
  width,
  accent,
  safe,
  format,
  models,
  busy,
  theme = "Dark",
}) {
  const out = [];
  const ink = accent.startsWith("#") ? chalk.hex(accent) : chalk.cyan;
  const write = (text, pad = 3, limit = 98) => {
    const cols = Math.max(8, Math.min(width - pad - 2, limit));
    for (const row of wrap(text, cols, { hard: true, trim: false }).split("\n"))
      out.push(row ? " ".repeat(pad) + row : "");
  };
  const activity = (items, current) => {
    const latest = items.at(-1);
    const compact = items.filter(
      (s) => s.title !== "Thinking" || s.detail || s === latest,
    );
    const shown = expanded
      ? compact
      : current
        ? items.filter(
            (s, i) =>
              i === items.length - 1 ||
              (s.lines?.length &&
                i === items.length - 2 &&
                latest.title === "Thinking"),
          )
        : items.filter((s) => s.lines?.length);
    for (const step of shown) {
      const detail =
        !expanded && step.title === "Running command"
          ? safe(commandPreview(String(step.detail || "")))
          : activityDetail(step, safe);
      if (step.title === "Progress") {
        write(chalk.dim("│ ") + safe(step.detail), 2);
        continue;
      }
      if (step.title === "Thinking") {
        if (!current && !detail) continue;
        if (expanded && !detail && step !== latest) continue;
        const summary = expanded
          ? detail
          : detail
              .replace(/\s+/g, " ")
              .trim()
              .slice(-Math.max(12, width - 20));
        write(
          chalk.dim("│ ") +
            ink("Thinking…") +
            (summary ? "  " + chalk.dim(summary) : ""),
          2,
        );
        continue;
      }
      const verb = verbs[step.title] || safe(step.title);
      write(
        chalk.dim("│ ") +
          (step.lines || (current && step === latest)
            ? ink(verb)
            : chalk.dim(verb)) +
          (detail ? "  " + detail : ""),
        2,
        120,
      );
      for (const line of (expanded ? step.lines : step.lines?.slice(0, 12)) ||
        [])
        write(
          (line.startsWith("+") ? chalk.green : chalk.red)(safe(line)),
          5,
          116,
        );
      if (!expanded && step.lines?.length > 12)
        write(
          chalk.dim("… " + (step.lines.length - 12) + " more lines   Ctrl+T"),
          5,
        );
    }
  };
  for (const e of log) {
    if (e.id === 0) {
      write(ink.bold(safe(e.title)), 1);
      write(chalk.dim(safe(models)), 1);
      write(chalk.dim(safe(e.body)), 1);
    } else if (e.title === "You") {
      const light = theme === "Light";
      const bg = light ? chalk.bgHex("#e8edf5") : chalk.bgHex("#252936");
      const fg = light ? "#111827" : "#f3f4f6";
      const cols = Math.max(8, Math.min(width - 2, 98));
      const boxWidth = Math.max(10, width - 2);
      const raw = "❯ " + userMessage(e, safe);
      for (const row of wrap(raw, cols - 2, { hard: true, trim: false }).split(
        "\n",
      )) {
        const plainLen = stripAnsi(row).length;
        const padRight = " ".repeat(Math.max(0, boxWidth - plainLen - 2));
        out.push(" " + bg.hex(fg)(" " + row + padRight + " "));
      }
    } else {
      const heading = e.title !== "Applied" || !e.steps?.length;
      if (heading) {
        const color = e.title === "Request failed" ? chalk.red : ink;
        write(color.bold((e.rich ? "● " : "") + safe(e.title)), 1);
      }
      if (e.steps?.length) activity(e.steps, false);
      if (e.summary) {
        write(
          chalk.dim(
            e.summary +
              (e.steps?.length
                ? "   ·   Ctrl+T " + (expanded ? "hide" : "details")
                : ""),
          ),
        );
        out.push("");
      }
      if (heading && e.body) write(e.rich ? format(e.body) : safe(e.body));
    }
    out.push("");
  }
  const replying = live && live !== "Working…" && live !== "Thinking…";
  if (steps.length || replying || live === "Thinking…") {
    write(ink.bold("● ") + chalk.bold(safe(busy || "Reply")), 1);
    if (steps.length && (!replying || expanded)) activity(steps, true);
    if (!steps.length && !replying) write(chalk.dim("Thinking…"));
    if (replying) write(format(live));
  }
  return out;
}
