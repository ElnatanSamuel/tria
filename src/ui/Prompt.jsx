import { pasteBlock, label, expand, display } from "./pastes.mjs";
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
  pasteUnits,
}) {
  const recall = useRef({ offset: 0, draft: "" });
  const buffer = useRef(value);
  const burst = useRef(null);
  const units = (v) => pasteUnits && display(pasteUnits.current) === v
    ? pasteUnits.current : Array.from(v);
  const cursor = useRef(units(value).length);
  const [, refresh] = useState(0);
  const last = useRef(value);
  if (
    last.current !== value &&
    value !== buffer.current &&
    !buffer.current.startsWith(value)
  ) {
    buffer.current = value;
    cursor.current = units(value).length;
  }
  last.current = value;
  useInput((s, k) => {
    const previous = burst.current;
    burst.current = null;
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
      /^['"]?(?:\/|~\/|\.\.?\/|[a-zA-Z]:[\\/])[^\r\n]+\.(?:png|jpe?g|gif|webp|mp3|wav|m4a|aac|flac|ogg)['"]?$/i.test(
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
      k.shift && !k.ctrl && !k.meta &&
      (k.upArrow || k.downArrow) &&
      history.length
    ) {
      const state = recall.current;
      if (!state.offset) state.draft = units(buffer.current);
      state.offset = Math.max(
        0,
        Math.min(history.length, state.offset + (k.upArrow ? 1 : -1)),
      );
      const recalled = history.at(-state.offset);
      const block = state.offset && pasteUnits && pasteBlock(recalled);
      const restored = state.offset ? (block ? [block] : Array.from(recalled)) : state.draft;
      if (pasteUnits) pasteUnits.current = restored;
      const next = display(restored);
      buffer.current = next;
      cursor.current = restored.length;
      onChange(next);

      return;
    }
    if (k.upArrow || k.downArrow) return;
    if (!k.leftArrow && !k.rightArrow) recall.current.offset = 0;
    if ((k.ctrl && s === "u") || s === "\x15") {
      if (pasteUnits) pasteUnits.current = [];
      buffer.current = "";
      cursor.current = 0;
      onChange("");
      refresh((n) => n + 1);
      return;
    }
    if ((k.ctrl && s === "l") || k.escape) {
      if (pasteUnits) pasteUnits.current = [];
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
    const chars = units(buffer.current).slice();
    let i = cursor.current;
    if (k.return) {
      const raw = expand(chars);
      // A folded paste must never secretly invoke a slash command.
      const line = raw.trimStart().startsWith("/") && !buffer.current.trimStart().startsWith("/")
        ? "Pasted text:\n" + raw : raw;
      if (pasteUnits) pasteUnits.current = [];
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
      // A terminal can split a single paste into many small reads.
      const merge = previous && previous.block === chars[i - 1] &&
        Date.now() - previous.at < 180 && s.length > 1;
      const block = pasteUnits && pasteBlock(merge ? previous.block.text + s : s);
      if (block) {
        if (merge) chars.splice(--i, 1);
        burst.current = { block, at: Date.now() };
      }
      const part = block ? [block] : Array.from(
        s.replace(/[\r\n]+/g, " ").replace(/[\x00-\x1f\x7f]/g, ""),
      ).slice(0, Math.max(0, 50000 - chars.length));
      chars.splice(i, 0, ...part);
      i += part.length;
    }
    cursor.current = i;
    if (pasteUnits) pasteUnits.current = chars;
    buffer.current = display(chars);
    onChange(buffer.current);
    refresh((n) => n + 1);
  });
  const a = units(value).map(u => typeof u === "string" ? u : label(u)),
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
