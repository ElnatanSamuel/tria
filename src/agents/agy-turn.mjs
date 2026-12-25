import { runAcpTurn } from "./acp.mjs";
import { hasBlockedPath, readCommand, scopedApproval } from "./interaction.mjs";
import { permissionKey } from "./permissions.mjs";

export async function permissionReply(
  params,
  mode,
  ask,
  platform = process.platform,
  onDeny,
  manualCommands = false,
  scopeOpts,
) {
  const { toolCall: tool = {}, options = [] } = params;
  const once = options.find((o) => o.kind === "allow_once");
  const toolLabel = tool.title || tool.kind || "tool";
  const key = permissionKey(tool.kind || toolLabel, {
    title: tool.title,
    locations: tool.locations,
    rawInput: tool.rawInput,
    command:
      tool.kind === "execute"
        ? (tool.rawInput?.CommandLine ?? tool.rawInput?.command ?? tool.title)
        : undefined,
  });
  const fail = (reason) => {
    onDeny?.(reason);
    return { outcome: { outcome: "cancelled" } };
  };
  if (!once || !ask)
    return fail("No interactive approval available for " + toolLabel + ".");
  if (
    mode === "plan" &&
    ["read", "search", "fetch"].includes(tool.kind) &&
    hasBlockedPath(tool.locations, tool.rawInput)
  )
    return fail(
      "Read-only step blocked excluded path in " + toolLabel + ".",
    );
  if (mode === "plan" && !["read", "search", "fetch"].includes(tool.kind)) {
    const command =
      tool.rawInput?.CommandLine ?? tool.rawInput?.command ?? tool.title;
    if (
      tool.kind !== "execute" ||
      typeof command !== "string" ||
      !command.trim() ||
      (!manualCommands && !readCommand(command)) ||
      (tool.rawInput?.command != null && tool.rawInput.command !== command)
    )
      return fail(
        "Read-only step blocked " +
          toolLabel +
          ". Use a file search or read tool.",
      );
  }
  const approval = scopedApproval(key, scopeOpts);
  if (approval.allowed)
    return { outcome: { outcome: "selected", optionId: once.optionId } };
  const rawDetails = JSON.stringify(
    { action: tool.title, locations: tool.locations, input: tool.rawInput },
    null,
    2,
  );
  if (!tool.title && !tool.rawInput)
    return fail("Antigravity sent an empty permission request.");
  if (rawDetails.length > 12000)
    return fail("Request too large to review. Ask for a smaller operation.");
  const details = rawDetails;
  const choice = await ask({
    title:
      manualCommands && tool.kind === "execute"
        ? "Antigravity · Run command? May change files"
        : (mode === "plan" && !["read", "search", "fetch"].includes(tool.kind)
            ? "Antigravity (plan mode) · "
            : "Antigravity · ") + toolLabel,
    details,
    items: approval.items,
  });
  if (approval.accept(choice)) {
    return { outcome: { outcome: "selected", optionId: once.optionId } };
  }
  return fail("Permission denied for " + toolLabel + ".");
}

// ACP selects its mode via session/set_mode after the session opens.
// The interactive CLI's --mode flag is not accepted by agy acp.
export function acpArgs(mode, leanAgy = false) {
  const args = ["acp", "--stdio"];
  if (leanAgy) args.push("--include-default-customizations=false");
  if (mode === "full") args.push("--dangerously-skip-permissions");
  return args;
}

export async function agyTurn({ mode, leanAgy, ...rest }) {
  return runAcpTurn({
    agent: "agy",
    label: "Antigravity",
    args: acpArgs(mode, leanAgy),
    mode,
    modeMap: { plan: "plan", edits: "accept-edits", auto: "auto" },
    permissionReply,
    missingSessionCode: "AGY_SESSION_MISSING",
    supportsEffort: true,
    supportsSetModel: true,
    ...rest,
  });
}
