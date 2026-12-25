import React, { useState, useRef } from "react";
import { Box, Text } from "ink";
import wrap from "wrap-ansi";
import { approvalView } from "./approval.mjs";
import Prompt from "./Prompt.mjs";

const clean = (s) =>
  String(s).replace(
    /[\x00-\x09\x0b-\x1f\x7f-\x9f\u202a-\u202e\u2066-\u2069]/g,
    (c) => "\\u" + c.charCodeAt(0).toString(16).padStart(4, "0"),
  );

export function dialogLayout(request, width, rows, full = false, index = 0) {
  const { items = [], free } = request;
  const { title, details, expandable } = approvalView(request, full);
  const count = free ? 1 : Math.min(items.length, 8, rows - 5);
  const height = Math.max(1, rows - count - 3);
  const selected = clean(items[index] ?? "");
  const extra = wrap(selected, Math.max(1, width - 2), { hard: true }).includes(
    "\n",
  )
    ? "\n› " + selected
    : "";
  const lines = wrap(
    clean(title) + (details ? "\n" + clean(details) : "") + extra,
    Math.max(1, width),
    { hard: true, trim: false },
  ).split("\n");
  return {
    count,
    height,
    lines,
    expandable,
    used: Math.min(height, lines.length) + count + 3,
  };
}

export default function Dialog({
  request,
  color,
  width,
  rows,
  ref,
  pageChat,
  wheelMode,
  onPasteCommand,
}) {
  const [index, select] = useState(0),
    current = useRef(0),
    [answer, set] = useState(""),
    [full, expand] = useState(false),
    [offset, scroll] = useState(0);
  const { items = [], free, finish } = request;
  const { count, height, lines, expandable } = dialogLayout(
    request,
    width,
    rows,
    full,
    index,
  );
  const last = Math.max(0, lines.length - height),
    top = Math.min(last, offset);
  React.useImperativeHandle(ref, () => (s, k) => {
    if (k.escape) return finish(null);
    if ((k.home || k.end) && last > 0)
      return scroll(k.home ? 0 : last);
    if ((k.pageUp || k.pageDown) && !last) return pageChat(k.pageUp);
    if (k.pageUp || k.pageDown)
      return scroll((o) =>
        Math.max(
          0,
          Math.min(last, Math.min(o, last) + (k.pageUp ? -height : height)),
        ),
      );
    if (request.usage && (k.upArrow || k.downArrow)) {
      scroll(o => Math.max(0, Math.min(last, o + (k.upArrow ? -1 : 1))));
      return;
    }
    if (free) return;
    if (k.tab && expandable) {
      expand((v) => !v);
      scroll(0);
      return;
    }
    if (k.ctrl || k.meta) return;
    const delta =
      k.upArrow || s === "k" ? -1 : k.downArrow || s === "j" ? 1 : 0;
    if (delta && items.length) {
      current.current = (current.current + delta + items.length) % items.length;
      scroll(0);
      select(current.current);
    }
    if (k.return && items.length) finish(current.current);
  });
  const start = Math.max(
    0,
    Math.min(index - Math.floor(count / 2), items.length - count),
  );
  const usage = request.usage;
  return (
    <Box
      flexDirection="column"
      borderStyle="round"
      borderColor={color}
      paddingX={1}
    >
      {lines.slice(top, top + height).map((line, i) => (
        <Text
          key={i}
          bold={(!top && !i) || (usage && /^(Session|Project|#\d+) ·?/.test(line))}
          color={
            usage && /[█░]/.test(line)
              ? (parseFloat(line.match(/([\d.]+)% left/)?.[1]) <= 10 ? "#ff7292" : "#8be4dd")
              : !top && !i
              ? color
              : line.startsWith("+ ")
                ? "green"
                : line.startsWith("- ")
                  ? "red"
                  : undefined
          }
        >
          {line || " "}
        </Text>
      ))}
      {free ? (
        <Prompt
          onPasteCommand={onPasteCommand}
          value={answer}
          onChange={set}
          onSubmit={(v) => v.trim() && finish(v.trim())}
        />
      ) : (
        items.slice(start, start + count).map((x, i) => {
          const active = i + start === index;
          return (
            <Text
              key={i}
              wrap="truncate-end"
              backgroundColor={active ? color : undefined}
              color={active ? "#10111b" : undefined}
            >
              {active ? "› " : "  "}
              {clean(x).replace(/\n/g, " ")}
            </Text>
          );
        })
      )}
      <Text dimColor wrap="truncate-end">
        {expandable ? (full ? "Tab compact  " : "Tab full command  ") : ""}
        {last
          ? "PgUp/Dn " +
            (top + 1) +
            "–" +
            (top + height) +
            "/" +
            lines.length +
            "  "
          : ""}
        {usage ? "↑↓ scroll  Enter/Esc close" : free ? "Enter submit  Esc cancel" : "↑↓ select  Enter confirm  Esc cancel"}{" "}
        {last ? "Ctrl+P/N chat" : "PgUp/Dn chat"}
        {wheelMode ? " · Drag chat to copy" : ""}
      </Text>
    </Box>
  );
}
