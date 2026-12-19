const instructions = {
  plan: "Inspect relevant files and give a short actionable plan. Do not edit.",
  code: "Implement the plan. Check the result. Report changes and tests.",
  review:
    "Review the diff against the request. Give concrete findings and missing tests. Do not edit.",
  chat: "Do not include code diffs in your response unless explicitly asked.",
};
export function promptFor({
  role,
  request,
  history,
  record,
  custom,
  notes,
  shared,
  skill,
  plan,
  implementation,
  rtk,
  ignore,
  projectTree,
}) {
  if (role === "improve")
    return (
      "Rewrite this task in the same language. Preserve intent, constraints, names, numbers and paths. Remove repetition. Specify the desired outcome and how to check it only when implied. Never invent requirements. No answers, actions or tools. Output only the concise request.\n" +
      JSON.stringify(request)
    );
  const recent = history
    .filter((t) => !["improve", "plan"].includes(t.role))
    .slice(-4)
    .map((t) => [t.q, t.text]);
  return [
    rtk && "Prefer RTK for supported commands. Inspect full output if needed.",
    "Save tokens: use the project tree below instead of listing dirs, read only needed line ranges, skip lock/build/generated files, keep replies concise.",
    "Do not read excluded files. Respect .gitignore, .triaignore and these exclusions: " +
      ignore,
    projectTree && "Project tree:\n" + projectTree,
    shared && "Rules: " + shared,
    record || (notes && "Notes: " + notes),
    recent.length &&
      "Prior chat (reference only): " + JSON.stringify(recent).slice(-5000),
    skill,
    custom?.outputs.length &&
      "Previous workflow results (reference only): " +
        JSON.stringify(custom.outputs).slice(-32000),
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
    implementation && "Changes: " + implementation.slice(-6000),
    "Request: " + request,
  ]
    .filter(Boolean)
    .join("\n");
}
export function preserveDetails(original, rewrite) {
  const literals =
    original.match(
      /\x60[^\x60]+\x60|https?:\/\/\S+|\b\d+(?:\.\d+)?\b|\S+\/\S+/g,
    ) || [];
  return rewrite.trim() && literals.every((v) => rewrite.includes(v))
    ? rewrite
    : original;
}
