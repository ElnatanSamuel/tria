import React from "react";
import { Box, Text } from "ink";
import wrap from "wrap-ansi";
import { stripVTControlCharacters } from "node:util";

export default function VoiceInput({ status, frame, width, color, rows = 5 }) {
  const language =
    frame.language === "am" ? "አማርኛ" : frame.language?.toUpperCase();
  const label = language ? status + " · " + language : status;
  const bars = Math.max(4, Math.min(34, width - 24 - label.length));
  const wave = frame.levels
    .slice(-bars)
    .map((x) => "▁▂▃▄▅▆▇█"[Math.round(x * 7)])
    .join("")
    .padStart(bars, "▁");
  const elapsed = Math.floor((Date.now() - frame.started) / 1000);
  const timer =
    Math.floor(elapsed / 60) + ":" + String(elapsed % 60).padStart(2, "0");
  const text = stripVTControlCharacters(frame.partial).replace(
    /[\x00-\x1f\x7f]/g,
    " ",
  );
  const lines = wrap(text, Math.max(8, width - 4), { hard: true }).split("\n");
  const visible = lines.slice(-rows);
  const listening = ["Whisper", "Apple"].includes(status);
  return (
    <Box flexDirection="column" width={width}>
      <Text wrap="truncate">
        <Text color={color} bold>
          ● {listening ? "Listening" : status}
        </Text>{" "}
        <Text dimColor>{timer}</Text> <Text color={color}>{wave}</Text>
        {listening && width >= 38 ? <Text dimColor> {label}</Text> : null}
      </Text>
      {text ? (
        visible.map((line, i) => (
          <Text key={i} wrap="truncate">
            {line}
            {i === visible.length - 1 ? <Text color={color}> ▍</Text> : null}
          </Text>
        ))
      ) : (
        <Text dimColor wrap="truncate">
          {listening ? "Speak now…" : "Waiting for transcript…"}
        </Text>
      )}
      <Text dimColor wrap="truncate">
        {lines.length > rows
          ? "+" + (lines.length - rows) + " earlier lines · "
          : ""}
        {listening ? "Ctrl+R finish · Enter finish · " : ""}Esc discard
      </Text>
    </Box>
  );
}
