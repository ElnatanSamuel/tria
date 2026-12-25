import { explainCommand } from "../core/explain.mjs";

// Collapse only simple find listings. Never rewrite what is sent to a provider.
export function commandPreview(command) {
  const listing =
    /^(rg --files(?: --hidden)?)((?: -g '![a-zA-Z0-9_.*?/-]+'){2,})( \.)?$/.exec(
      command,
    );
  if (listing)
    return (
      listing[1] +
      " [" +
      (listing[2].split(" -g ").length - 1) +
      " exclusions]" +
      (listing[3] || "")
    );
  const match =
    /^(find \. (?:-maxdepth \d+ )?)((?:-not -(?:path|name) '[\w./*?-]+' ){2,})(\| sort)?$/.exec(
      command + (command.endsWith("| sort") ? "" : " "),
    );
  if (!match) return command;
  return (
    match[1] +
    "[" +
    (match[2].split("-not ").length - 1) +
    " exclusions]" +
    (match[3] ? " | sort" : "")
  );
}

export function approvalView({ title, details = "" }, full = false) {
  if (title === "Approve item/commandExecution/requestApproval once?")
    title = "Codex · Run command?";
  if (title === "Approve item/fileChange/requestApproval once?")
    title = "Codex · Apply file changes?";
  let data;
  try {
    data = JSON.parse(details);
  } catch {
    return { title, details };
  }
  const command =
    data?.input?.CommandLine ?? data?.input?.command ?? data?.command;
  if (
    typeof command !== "string" ||
    !command ||
    /[\x00-\x1f\x7f]/.test(command)
  )
    return { title, details };
  if (title === "Antigravity (plan mode) · " + command)
    title = "Antigravity · Read-only step · Run command?";
  if (title === "Antigravity · " + command)
    title = "Antigravity · Run command?";
  if (data.action === command) delete data.action;
  if (data.input?.CommandLine === command) {
    delete data.input.CommandLine;
  } else if (data.input?.command === command) {
    delete data.input.command;
  }
  if (
    data.input &&
    typeof data.input === "object" &&
    !Object.keys(data.input).length
  )
    delete data.input;
  if (data.command === command) delete data.command;
  const preview = commandPreview(command);
  const explanation = explainCommand(command);
  const extra = Object.entries(data).map(
    ([key, value]) => JSON.stringify(key) + "  " + JSON.stringify(value),
  );
  return {
    title,
    details: [
      ...(explanation.classified
        ? [`[${explanation.risk}] ${explanation.summary}`]
        : []),
      "$ " + (full ? command : preview),
      ...extra,
    ].join("\n"),
    explanation,
    expandable: preview !== command,
  };
}
