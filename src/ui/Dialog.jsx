import React, { useState } from "react";
import { Box, Text, useInput } from "ink";
import { stripVTControlCharacters } from "node:util";
import Prompt from "./Prompt.mjs";
const clean = (s) =>
  stripVTControlCharacters(String(s)).replace(/[\x00-\x09\x0b-\x1f\x7f]/g, "");
export default function Dialog({ request, color }) {
  const [index, select] = useState(0),
    [answer, set] = useState("");
  const { title, items = [], free, finish } = request;
  useInput((s, k) => {
    if (k.escape) return finish(null);
    if (free) return;
    if (k.upArrow || k.downArrow)
      select((i) => (i + (k.upArrow ? -1 : 1) + items.length) % items.length);
    if (k.return) finish(index);
  });
  const start = Math.max(0, index - 4);
  return (
    <Box
      flexDirection="column"
      borderStyle="round"
      borderColor={color}
      paddingX={1}
    >
      <Text bold color={color}>
        {clean(title)}
      </Text>
      {free ? (
        <Prompt
          value={answer}
          onChange={set}
          onSubmit={(v) => v.trim() && finish(v.trim())}
        />
      ) : (
        items.slice(start, start + 8).map((x, i) => (
          <Text key={i} color={i + start === index ? color : undefined}>
            {i + start === index ? "› " : "  "}
            {clean(x)}
          </Text>
        ))
      )}
      <Text dimColor>
        {free ? "Enter submit" : "↑↓ select   Enter confirm"} Esc cancel
      </Text>
    </Box>
  );
}
