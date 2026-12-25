import { fileLink, styleLinks } from "./links.mjs";
import React from "react";
import { Box, Text } from "ink";
import { knot, showKnot } from "../core/brand.mjs";
import { totals, tokenLine, spent } from "../core/usage.mjs";
const number = new Intl.NumberFormat("en", {
  maximumFractionDigits: 1,
  notation: "compact",
});
export function Message({ entry, accent, safe, models }) {
  const { title, body } = entry;
  return (
    <Box alignItems="center" marginBottom={1} paddingX={1}>
      {showKnot(process.stdout.columns) && (
        <Box width={12}>
          <Text color={accent}>{knot}</Text>
        </Box>
      )}
      <Box flexDirection="column" flexShrink={1}>
        <Text bold>{safe(title)}</Text>
        {models ? <Text dimColor>{safe(models)}</Text> : null}
        <Text dimColor>{safe(body)}</Text>
      </Box>
    </Box>
  );
}
export function Status({
  label,
  mode,
  improve,
  turns,
  budget,
  accent,
  scroll = 0,
  touched = 0,
  filesOpen = false,
}) {
  const stats = totals(turns);
  return (
    <Box width="100%" justifyContent="space-between" paddingX={1}>
      <Box flexShrink={1}>
        <Text wrap="truncate">
          <Text color={accent}>{label}</Text>
          {" · mode: "}
          <Text color={accent} bold>
            {mode}
          </Text>
          {touched > 0 || filesOpen
            ? ` · ${touched} file${touched === 1 ? "" : "s"} (Ctrl+O)`
            : ""}
          {improve && improve !== "off" ? " · improve" : ""}
        </Text>
      </Box>
      <Box flexShrink={0}>
        {scroll > 0 && (
          <Text backgroundColor="#3b3f4a" color="#ffffff">
            {" Jump to bottom ↓ "}
          </Text>
        )}
        <Text>
          {" "}
          {(process.stdout.columns || 80) < 76
            ? "/usage"
            : "Session · " + tokenLine(stats, true)}
          {budget && spent(turns) >= budget * 0.8
            ? " ⚠ " + number.format(spent(turns)) + "/" + number.format(budget)
            : ""}
        </Text>
      </Box>
    </Box>
  );
}
function formatDiffLines(diff, maxRows) {
  const out = [];
  let oldNum = 0,
    newNum = 0,
    sawHunk = false;
  for (const line of String(diff || "").split("\n")) {
    if (
      !line ||
      line.startsWith("diff --git") ||
      line.startsWith("index ") ||
      line.startsWith("---") ||
      line.startsWith("+++")
    )
      continue;
    const hunk = line.match(/^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/);
    if (hunk) {
      if (sawHunk) out.push({ kind: "sep", num: "", sign: " ", text: "…" });
      sawHunk = true;
      oldNum = Number(hunk[1]);
      newNum = Number(hunk[2]);
      continue;
    }
    if (line.startsWith("+")) {
      out.push({
        kind: "add",
        num: String(newNum++).padStart(3),
        sign: "+",
        text: line.slice(1),
      });
    } else if (line.startsWith("-")) {
      out.push({
        kind: "del",
        num: String(oldNum++).padStart(3),
        sign: "-",
        text: line.slice(1),
      });
    } else if (line.startsWith(" ")) {
      out.push({
        kind: "ctx",
        num: String(newNum++).padStart(3),
        sign: " ",
        text: line.slice(1),
      });
      oldNum++;
    }
    if (out.length >= maxRows) break;
  }
  return out;
}
export function FilesPane({ files, index, accent, width, height, safe }) {
  const selected = files[index];
  const listRows = Math.min(
    files.length || 1,
    Math.max(2, Math.min(6, Math.floor(height / 4))),
  );
  const listStart = Math.max(
    0,
    Math.min(index - Math.floor(listRows / 2), Math.max(0, files.length - listRows)),
  );
  const visibleFiles = files.slice(listStart, listStart + listRows);
  const diffRows = Math.max(3, height - listRows - 4);
  const diffLines = formatDiffLines(selected?.diff, diffRows);
  const contentWidth = Math.max(12, width - 3);
  return (
    <Box
      flexDirection="column"
      width={width}
      height={height}
      overflow="hidden"
      flexShrink={0}
      borderStyle="single"
      borderTop={false}
      borderBottom={false}
      borderRight={false}
      borderColor={accent}
      paddingX={1}
    >
      <Box justifyContent="space-between">
        <Text bold color={accent}>
          Changes ({files.length})
        </Text>
        <Text dimColor>Ctrl+↑↓ · Ctrl+O</Text>
      </Box>
      {!files.length ? (
        <Text dimColor>No changes in this chat.</Text>
      ) : (
        <>
          {visibleFiles.map((f, offset) => {
            const i = listStart + offset;
            const active = i === index;
            const stats =
              f.added || f.removed ? ` +${f.added} -${f.removed}` : "";
            const maxLabel = Math.max(8, contentWidth - stats.length - 4);
            const rawName = safe(f.path);
            const shortName =
              rawName.length > maxLabel
                ? "…" + rawName.slice(-(maxLabel - 1))
                : rawName;
            return (
              <Text
                key={f.path}
                wrap="truncate"
                backgroundColor={active ? accent : undefined}
                color={active ? "#10111b" : undefined}
              >
                {active ? "› " : "  "}
                {f.status} {styleLinks(fileLink(f.path, shortName))}
                {stats}
              </Text>
            );
          })}
          {selected && (
            <Box flexDirection="column">
              <Text dimColor wrap="truncate">
                {"─".repeat(contentWidth)}
              </Text>
              <Text bold dimColor wrap="truncate">
                {safe(selected.path)}
              </Text>
              {diffLines.length ? (
                diffLines.map((row, i) => {
                  const raw = `${row.num} ${row.sign} ${safe(row.text)}`;
                  const padded = raw
                    .slice(0, contentWidth)
                    .padEnd(contentWidth);
                  if (row.kind === "sep")
                    return (
                      <Text key={i} dimColor wrap="truncate">
                        {"…"}
                      </Text>
                    );
                  if (row.kind === "add")
                    return (
                      <Text
                        key={i}
                        wrap="truncate"
                        backgroundColor="#0d4a05"
                        color="#c8ff8c"
                      >
                        {padded}
                      </Text>
                    );
                  if (row.kind === "del")
                    return (
                      <Text
                        key={i}
                        wrap="truncate"
                        backgroundColor="#4a1212"
                        color="#ff9b9b"
                      >
                        {padded}
                      </Text>
                    );
                  return (
                    <Text key={i} wrap="truncate" dimColor>
                      {raw}
                    </Text>
                  );
                })
              ) : (
                <Text dimColor>
                  {selected.status === "?"
                    ? "New untracked file"
                    : "No text diff available"}
                </Text>
              )}
            </Box>
          )}
        </>
      )}
    </Box>
  );
}
