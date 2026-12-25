import { pasteBlock, label, expand, display } from "./pastes.mjs";
import React, { useRef, useState } from "react";
import { Text, useInput } from "ink";
export default function Prompt({
  value,
  placeholder,
  commandLength = 0,
  commandColor,
  onPasteCommand,
  onMediaPath,
  onChange,
  onSubmit,
  onCopy,
  history = [],
  pasteUnits,
}) {
  const recall = useRef({ offset: 0, draft: "" });
  const buffer = useRef(value);
  const burst = useRef(null);
  const dragStart = useRef(null);
  const units = (v) => pasteUnits && display(pasteUnits.current) === v
    ? pasteUnits.current : Array.from(v);
  const cursor = useRef(units(value).length);
  const anchor = useRef(null);
  const [, refresh] = useState(0);
  const last = useRef(value);
  if (
    last.current !== value &&
    value !== buffer.current &&
    (value === "" || !buffer.current.startsWith(value))
  ) {
    buffer.current = value;
    cursor.current = units(value).length;
    anchor.current = null;
  }
  last.current = value;
  useInput((s, k) => {
    const previous = burst.current;
    burst.current = null;
    if (
      ((k.super || k.meta) && s.toLowerCase() === "v") ||
      /^(?:\x1b)?\[(?:(?:118|86);9u|27;9;(?:118|86)~)$/.test(s)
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
    const pointer = /^\x1b?\[<(0|32);(\d+);(\d+)([Mm])$/.exec(s);
    if (pointer) {
      const col = Number(pointer[2]) - 1;
      const row = Number(pointer[3]) - 1;
      const release = pointer[4] === "m";
      const chars = units(buffer.current);
      const rows = process.stdout.rows || 24;
      const inPrompt = row >= Math.max(0, rows - 6) && row < rows - 1;
      const pos = Math.max(0, Math.min(chars.length, col - 2));
      if (!release && pointer[1] === "0" && inPrompt && chars.length > 0 && !buffer.current.includes("\n")) {
        dragStart.current = { start: pos, prevCursor: cursor.current };
      } else if (dragStart.current !== null && (pointer[1] === "32" || release)) {
        const { start, prevCursor } = dragStart.current;
        if (pos !== start) {
          anchor.current = start;
          cursor.current = pos;
          if (release && onCopy) {
            const lo = Math.min(start, pos);
            const hi = Math.max(start, pos);
            const selected = display(chars.slice(lo, hi));
            if (selected) {
              try {
                onCopy(selected);
              } catch {}
            }
          }
          refresh((n) => n + 1);
        } else if (release) {
          // Single click without drag: keep original cursor position untouched.
          cursor.current = prevCursor;
        }
        if (release) dragStart.current = null;
      }
      return;
    }
    if (
      /\x1b?\[<\d+;\d+;\d+[mM]/.test(s) ||
      k.pageUp ||
      k.pageDown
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
      anchor.current = null;
      onChange("");
      refresh((n) => n + 1);
      return;
    }
    if ((k.ctrl && s === "l") || k.escape) {
      if (pasteUnits) pasteUnits.current = [];
      buffer.current = "";
      cursor.current = 0;
      anchor.current = null;
      onChange("");
      return;
    }
    if (k.super && s.toLowerCase() === "a") {
      const len = units(buffer.current).length;
      if (len > 0) {
        anchor.current = 0;
        cursor.current = len;
        refresh((n) => n + 1);
      }
      return;
    }
    const mac = process.platform === "darwin";
    const jumpStart =
      k.home ||
      s === "\x1b[H" ||
      s === "\x1b[1~" ||
      (mac
        ? ((k.super || k.meta) && k.leftArrow) ||
          /^(?:\x1b)?\[1;9D$/.test(s) ||
          (k.ctrl && s === "a" && Boolean(buffer.current))
        : (k.ctrl && k.leftArrow) || /^(?:\x1b)?\[1;5D$/.test(s));
    const jumpEnd =
      k.end ||
      s === "\x1b[F" ||
      s === "\x1b[4~" ||
      (mac
        ? ((k.super || k.meta) && k.rightArrow) ||
          /^(?:\x1b)?\[1;9C$/.test(s) ||
          (k.ctrl && s === "e" && Boolean(buffer.current))
        : (k.ctrl && k.rightArrow) || /^(?:\x1b)?\[1;5C$/.test(s));
    if (jumpStart || jumpEnd) {
      const len = units(buffer.current).length;
      if (k.shift) {
        if (anchor.current === null) anchor.current = cursor.current;
      } else {
        anchor.current = null;
      }
      cursor.current = jumpStart ? 0 : len;
      refresh((n) => n + 1);
      return;
    }
    const newline = (k.return && k.shift) || s === "\n" ||
      (k.ctrl && s === "j") || /^(?:\x1b)?\[(?:13;2(?:[:;]\d+)*u|27;2;13~)$/.test(s);
    if (!newline && (
      k.tab ||
      k.escape ||
      k.upArrow ||
      k.downArrow ||
      k.ctrl ||
      k.meta ||
      s === "\x16" ||
      /^(?:\x1b)?\[(?:(?:118|86);5u|27;5;(?:118|86)~)$/.test(s) ||
      s === "\x1b[Z" ||
      s === "\x1b[9;2u"
    ))
      return;
    const chars = units(buffer.current).slice();
    let i = cursor.current;
    const hasSel = anchor.current !== null && anchor.current !== i;
    const selStart = hasSel ? Math.min(anchor.current, i) : i;
    const selEnd = hasSel ? Math.max(anchor.current, i) : i;
    if (newline) {
      if (hasSel) {
        chars.splice(selStart, selEnd - selStart);
        i = selStart;
        anchor.current = null;
      }
      if (chars.length < 50000) chars.splice(i++, 0, "\n");
    } else if (k.return) {
      const raw = expand(chars);
      // A folded paste must never secretly invoke a slash command.
      const line = raw.trimStart().startsWith("/") && !buffer.current.trimStart().startsWith("/")
        ? "Pasted text:\n" + raw : raw;
      if (pasteUnits) pasteUnits.current = [];
      if (line.trim()) {
        buffer.current = "";
        cursor.current = 0;
        anchor.current = null;
      }
      onSubmit(line);
      return;
    } else if (k.leftArrow) {
      if (k.shift) {
        if (anchor.current === null) anchor.current = i;
        i = Math.max(0, i - 1);
      } else {
        i = hasSel ? selStart : Math.max(0, i - 1);
        anchor.current = null;
      }
    } else if (k.rightArrow) {
      if (k.shift) {
        if (anchor.current === null) anchor.current = i;
        i = Math.min(chars.length, i + 1);
      } else {
        i = hasSel ? selEnd : Math.min(chars.length, i + 1);
        anchor.current = null;
      }
    } else if (k.backspace || k.delete) {
      if (hasSel) {
        chars.splice(selStart, selEnd - selStart);
        i = selStart;
        anchor.current = null;
      } else if (i > 0) {
        chars.splice(--i, 1);
      }
    } else {
      if (hasSel) {
        chars.splice(selStart, selEnd - selStart);
        i = selStart;
        anchor.current = null;
      }
      // A terminal can split a single paste into many small reads.
      const merge = previous && previous.block === chars[i - 1] &&
        Date.now() - previous.at < 180 && s.length > 1;
      const block = pasteUnits && pasteBlock(merge ? previous.block.text + s : s);
      if (block) {
        if (merge) chars.splice(--i, 1);
        burst.current = { block, at: Date.now() };
      }
      const part = block ? [block] : Array.from(
        s.replace(/\r\n?/g, "\n").replace(/[\x00-\x09\x0b-\x1f\x7f]/g, ""),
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
    i = cursor.current,
    selA = anchor.current;
  const hasSel = selA !== null && selA !== i;
  const selStart = hasSel ? Math.min(selA, i) : i;
  const selEnd = hasSel ? Math.max(selA, i) : i;
  // Keep the inverse cursor visible inside the colored command as well.
  const segment = (start, end) => {
    if (start >= commandLength) return a.slice(start, end).join("");
    const split = Math.min(commandLength, end);
    return <>
      <Text color={commandColor}>{a.slice(start, split).join("")}</Text>
      {a.slice(split, end).join("")}
    </>;
  };
  return value ? (
    hasSel ? (
      <Text>
        {segment(0, selStart)}
        <Text inverse>{a.slice(selStart, selEnd).join("")}</Text>
        {segment(selEnd, a.length)}
      </Text>
    ) : (
      <Text>
        {segment(0, i)}
        {a[i] === "\n" ? (
          <>
            <Text inverse> </Text>
            {"\n"}
          </>
        ) : (
          <Text inverse color={i < commandLength ? commandColor : undefined}>
            {a[i] || " "}
          </Text>
        )}
        {segment(i + 1, a.length)}
      </Text>
    )
  ) : (
    <Text>
      <Text inverse> </Text>
      <Text dimColor> {placeholder || "Type your answer…"}</Text>
    </Text>
  );
}
