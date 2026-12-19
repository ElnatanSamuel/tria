import React, { useRef, useState } from "react";
import { Text, useInput } from "ink";
export default function Prompt({
  value,
  placeholder,
  onPasteCommand,
  onMediaPath,
  onChange,
  onSubmit,
  history = [],
  browsingCommands = false,
}) {
  const recall = useRef({ offset: 0, draft: "" });
  const buffer = useRef(value);
  const cursor = useRef(Array.from(value).length);
  const [, refresh] = useState(0);
  const last = useRef(value);
  if (
    last.current !== value &&
    value !== buffer.current &&
    !buffer.current.startsWith(value)
  ) {
    buffer.current = value;
    cursor.current = Array.from(value).length;
  }
  last.current = value;
  useInput((s, k) => {
    if (
      (k.super && s.toLowerCase() === "v") ||
      /^(?:\x1b)?\[(?:118|86);9u$/.test(s)
    ) {
      s = onPasteCommand?.();
      if (!s) return;
      k = {};
    }
    if (
      s.length > 1 &&
      /^['"]?(?:\/|~\/|\.\.?\/)[^\r\n]+\.(?:png|jpe?g|gif|webp|mp3|wav|m4a|aac|flac|ogg)['"]?$/i.test(
        s.trim(),
      ) &&
      !buffer.current.startsWith("/attach ") &&
      onMediaPath?.(s.trim())
    )
      return;
    if (
      /\x1b?\[<\d+;\d+;\d+[mM]/.test(s) ||
      k.pageUp ||
      k.pageDown ||
      k.end ||
      s === "\x1b[F" ||
      s === "\x1b[4~"
    )
      return;
    if (
      k.shift &&
      !k.ctrl &&
      (k.upArrow || k.downArrow) &&
      !browsingCommands &&
      history.length
    ) {
      const state = recall.current;
      if (!state.offset) state.draft = buffer.current;
      state.offset = Math.max(
        0,
        Math.min(history.length, state.offset + (k.upArrow ? 1 : -1)),
      );
      const next = state.offset ? history.at(-state.offset) : state.draft;
      buffer.current = next;
      cursor.current = Array.from(next).length;
      onChange(next);

      return;
    }
    if (!k.leftArrow && !k.rightArrow) recall.current.offset = 0;
    if ((k.ctrl && s === "u") || s === "\x15") {
      buffer.current = "";
      cursor.current = 0;
      onChange("");
      refresh((n) => n + 1);
      return;
    }
    if ((k.ctrl && s === "l") || k.escape) {
      buffer.current = "";
      cursor.current = 0;
      onChange("");
      return;
    }
    if (
      k.tab ||
      k.escape ||
      k.upArrow ||
      k.downArrow ||
      k.ctrl ||
      k.meta ||
      s === "\x16" ||
      s === "\x1b[118;5u" ||
      s === "\x1b[86;5u" ||
      s === "\x1b[Z" ||
      s === "\x1b[9;2u"
    )
      return;
    const chars = Array.from(buffer.current);
    let i = cursor.current;
    if (k.return) {
      const line = buffer.current;
      if (line.trim()) {
        buffer.current = "";
        cursor.current = 0;
      }
      onSubmit(line);
      return;
    }
    if (k.leftArrow) i = Math.max(0, i - 1);
    else if (k.rightArrow) i = Math.min(chars.length, i + 1);
    else if (k.backspace || k.delete) {
      if (i > 0) chars.splice(--i, 1);
    } else {
      const part = Array.from(
        s.replace(/[\r\n]+/g, " ").replace(/[\x00-\x1f\x7f]/g, ""),
      ).slice(0, 50000 - chars.length);
      chars.splice(i, 0, ...part);
      i += part.length;
    }
    cursor.current = i;
    buffer.current = chars.join("");
    onChange(buffer.current);
    refresh((n) => n + 1);
  });
  const a = Array.from(value),
    i = cursor.current;
  return value ? (
    <Text>
      {a.slice(0, i).join("")}
      <Text inverse>{a[i] || " "}</Text>
      {a.slice(i + 1).join("")}
    </Text>
  ) : (
    <Text>
      <Text inverse> </Text>
      <Text dimColor> {placeholder || "Type your answer…"}</Text>
    </Text>
  );
}
