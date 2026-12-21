// Keep pasted content as one editable unit. Only submission expands the units.
export function pasteBlock(raw) {
  const text = raw.replace(/\r\n?/g, "\n").replace(/[\x00-\x08\x0b-\x1f\x7f]/g, "");
  const lines = text.split("\n");
  if (lines.length < 5 && text.length < 500) return null;
  return { text, lines: lines.length, length: Array.from(text).length };
}

export function label(block) {
  const size = block.lines > 1 ? block.lines + " lines" : block.length + " chars";
  return "[Pasted " + size + "]";
}

export function expand(units) {
  return units.map(u => typeof u === "string" ? u : u.text).join("");
}
export function display(units) {
  return units.map(u => typeof u === "string" ? u : label(u)).join("");
}
