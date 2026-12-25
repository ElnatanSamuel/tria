import { concise, handoff } from "./handoff.mjs";
const instructions = {
  plan: "Inspect relevant files and give a short actionable plan. Do not edit.",
  code: "Implement the plan. Check the result. Report changes and tests.",
  review:
    "Review the diff against the request. Give concrete findings and missing tests. Do not edit.",
  chat: "Do not include code diffs in your response unless explicitly asked.",
};
export function compactPromptText(text) {
  const src = String(text || "");
  if (!src || src.length < 40) return src.trim();
  const blocks = [];
  const masked = src.replace(/```[\s\S]*?```|`[^`]+`/g, (m) => {
    blocks.push(m);
    return `\x00BLK${blocks.length - 1}\x00`;
  });
  const cleaned = masked
    .replace(
      /\b(?:could you |can you |would you )?(?:please|kindly)\b[, ]*/gi,
      "",
    )
    .replace(/\bthank(?:s| you)(?: in advance| so much| very much)?[!.]*/gi, "")
    .replace(/[ \t]{2,}/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  return cleaned.replace(/\x00BLK(\d+)\x00/g, (_, i) => blocks[Number(i)]);
}

export function promptFor({
  role,
  request,
  history,
  record,
  custom,
  notes,
  shared,
  contextChanged,
  skill,
  plan,
  implementation,
  rtk,
  ignore,
  projectTree,
  compact = true,
  tight = false,
  economy = false,
}) {
  if (role === "improve")
    return (
      "Rewrite this task in the same language. Preserve intent, constraints, names, numbers and paths. Remove repetition. Specify the desired outcome and how to check it only when implied. Never invent requirements. No answers, actions or tools. Output only the concise request.\n" +
      JSON.stringify(request)
    );
  const recent = [];
  const maxRecent = economy ? 2 : 4;
  for (let i = history.length - 1; i >= 0 && recent.length < maxRecent; i--) {
    const t = history[i];
    if (t.role !== "improve" && t.role !== "plan")
      recent.unshift([t.q, t.text]);
  }
  const effectiveRequest = economy ? compactPromptText(request) : request;
  const chatLimit = economy ? 1500 : tight ? 2200 : 5000;
  const flowLimit = economy ? 8000 : tight ? 12000 : 32000;
  return [
    rtk && "Prefer RTK for supported commands. Inspect full output if needed.",
    economy
      ? "Economy mode: be brief, read only targeted lines, skip preamble."
      : "Read only relevant lines. Skip generated files. Be concise.",
    "Never read files excluded by .gitignore, .triaignore" +
      (ignore ? " or " + ignore : "") +
      ".",
    projectTree && "Project tree:\n" + projectTree,
    contextChanged &&
      "Replace previous Tria project rules and pinned notes with the following (omitted means cleared).",
    shared && "Rules: " + shared,
    record || (notes && "Notes: " + notes),
    recent.length &&
      "Prior chat (reference only): " +
        (compact
          ? handoff(recent, effectiveRequest, chatLimit)
          : JSON.stringify(recent).slice(-chatLimit)),
    skill,
    custom?.outputs.length &&
      "Previous workflow results (reference only): " +
        (compact
          ? handoff(custom.outputs, effectiveRequest, flowLimit, true)
          : JSON.stringify(custom.outputs).slice(-flowLimit)),
    custom
      ? "Current step: " +
        custom.label +
        "\n" +
        custom.instruction +
        "\n" +
        (role === "code"
          ? "Check and report the changes you make."
          : "Read-only step. Do not edit files.")
      : instructions[role],
    plan && "Plan: " + plan,
    implementation &&
      "Changes: " +
        (compact
          ? handoff([["Changes", implementation]], effectiveRequest, economy ? 3000 : 6000)
          : implementation.slice(economy ? -3000 : -6000)),
    "Request: " + effectiveRequest,
  ]
    .filter(Boolean)
    .join("\n");
}
export function preserveDetails(original, rewrite) {
  const literals = (
    original.match(
      /\x60[^\x60]+\x60|https?:\/\/[^\s)>]+|\b\d+(?:\.\d+)?\b|[\w./-]+\/[\w./-]+/g,
    ) || []
  ).map((v) => v.replace(/[.,;:!?)]+$/, ""));
  return rewrite.trim() && literals.every((v) => !v || rewrite.includes(v))
    ? rewrite
    : original;
}
