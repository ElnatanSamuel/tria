import { commandPreview } from "./approval.mjs";
import { groupActivitySteps } from "../core/activity-group.mjs";
import chalk from "chalk";
import wrap from "wrap-ansi";
import { stripVTControlCharacters as stripAnsi } from "node:util";
import stringWidth from "string-width";
import { activityDetail, userMessage, styleLinks } from "./links.mjs";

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
}) {
  const out = [];
  const ink = accent.startsWith("#") ? chalk.hex(accent) : chalk.cyan;
  const write = (text, pad = 3, limit = 98) => {
    const cols = Math.max(8, Math.min(width - pad - 2, limit));
    for (const row of wrap(text, cols, { hard: true, trim: false }).split("\n"))
      out.push(row ? " ".repeat(pad) + row : "");
  };
  const activity = (items, current) => {
    const groups = groupActivitySteps(items);
    const baseName = (s) =>
      String(s || "").split(/[\\/]/).pop() || String(s || "");
    for (let gi = 0; gi < groups.length; gi++) {
      const g = groups[gi];
      const isLast = gi === groups.length - 1;
      const first = g.items[0];
      const last = g.items[g.items.length - 1];

      if (g.kind === "think") {
        const detail = activityDetail(last, safe);
        if (!current && !detail) continue;
        const summary = expanded
          ? detail
          : detail
              .replace(/\s+/g, " ")
              .trim()
              .slice(-Math.max(12, width - 22));
        write(
          chalk.dim("│ ") +
            ink("Thinking") +
            (summary ? "  " + chalk.dim(summary) : ""),
          2,
        );
        continue;
      }

      if (g.kind === "read") {
        const label =
          g.items.length === 1
            ? baseName(first.detail) || "1 file"
            : `${g.items.length} files`;
        write(
          chalk.dim("│ ") +
            (current && isLast ? ink("Read") : chalk.dim("Read")) +
            "  " +
            safe(label) +
            (!expanded && g.items.length > 1 ? chalk.dim("   Ctrl+T") : ""),
          2,
          120,
        );
        if (expanded) {
          for (const it of g.items)
            write(chalk.dim("  " + activityDetail(it, safe)), 4, 116);
        }
        continue;
      }

      if (g.kind === "edit") {
        const verb = first.title === "File removed" ? "Removed" : "Edited";
        const stats = g.counts
          ? "  " +
            (g.counts.added ? chalk.green("+" + g.counts.added) + " " : "") +
            (g.counts.removed ? chalk.red("-" + g.counts.removed) : "")
          : "";
        write(
          chalk.dim("│ ") +
            ink(verb) +
            "  " +
            safe(baseName(first.detail)) +
            stats,
          2,
          120,
        );
        if (expanded || current) {
          for (const line of (expanded ? first.lines : first.lines?.slice(0, 8)) || [])
            write(
              (line.startsWith("+") ? chalk.green : chalk.red)(safe(line)),
              5,
              116,
            );
          if (!expanded && first.lines?.length > 8)
            write(
              chalk.dim("… " + (first.lines.length - 8) + " more lines   Ctrl+T"),
              5,
            );
        }
        continue;
      }

      if (g.kind === "run") {
        const detail = expanded
          ? activityDetail(first, safe)
          : safe(commandPreview(String(first.detail || "")));
        write(
          chalk.dim("│ ") +
            (current && isLast ? ink("Running") : chalk.dim("Ran")) +
            (detail ? "  " + detail : ""),
          2,
          120,
        );
        continue;
      }

      const verb = verbs[first.title] || safe(first.title);
      const detail = activityDetail(last, safe);
      write(
        chalk.dim("│ ") +
          (current && isLast ? ink(verb) : chalk.dim(verb)) +
          (detail ? "  " + detail : ""),
        2,
        120,
      );
    }
  };
  for (const e of log) {
    if (e.id === 0) {
      write(ink.bold(safe(e.title)), 1);
      write(chalk.dim(safe(models)), 1);
      write(chalk.dim(safe(e.body)), 1);
    } else if (e.title === "You") {
      const bg = chalk.bgHex("#252936");
      const fg = "#f3f4f6";
      const cols = Math.max(8, Math.min(width - 2, 98));
      const boxWidth = Math.max(10, width - 2);
      const raw = "❯ " + userMessage(e, safe);
      for (const row of wrap(raw, cols - 2, { hard: true, trim: false }).split(
        "\n",
      )) {
        const plainLen = stringWidth(stripAnsi(row));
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
  return out.map(styleLinks);
}
