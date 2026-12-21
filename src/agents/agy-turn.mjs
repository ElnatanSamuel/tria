import { hasBlockedPath, readCommand, scopedApproval } from "./interaction.mjs";
import { guardedSpawn } from "./guard.mjs";
import { createInterface } from "node:readline";
import { envFor } from "./profiles.mjs";
import { stopGroup } from "../core/controls.mjs";
import { permissionKey } from "./permissions.mjs";
import { watchChanges } from "./activity.mjs";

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

export async function agyTurn({
  model,
  manualCommands,
  effort,
  prompt,
  mode,
  id,
  signal,
  ask,
  onStep,
  onThinking,
  update,
  role,
  permissionScope,
  leanAgy,
  cwd,
}) {
  signal.throwIfAborted();
  let windowUsage = {};
  const args = acpArgs(mode, leanAgy);
  const { child, cwd: guardedCwd } = guardedSpawn("agy", args, mode, {
    cwd,
    env: envFor("agy"),
  });
  const stop = () => stopGroup(child);
  const send = (data) =>
    child.stdin.write(JSON.stringify({ jsonrpc: "2.0", ...data }) + "\n");
  const rpc = (id, method, params) => send({ id, method, params });
  let sessionId,
    answer = "",
    err = "",
    setup = true,
    usage,
    actual = model,
    denied = false,
    deniedReason = "",
    expected = 1;
  let finishChanges;
  const steps = [],
    calls = new Map();
  function step(s) {
    steps.push(s);
    if (steps.length > 40) steps.shift();
    onStep?.(s);
    update("Working…");
  }
  signal.addEventListener("abort", stop, { once: true });
  child.stdin.on("error", () => {});
  child.on("error", (e) => (err = e.message));
  child.stderr
    .setEncoding("utf8")
    .on("data", (chunk) => (err = (err + chunk).slice(-900)));
  const timer = setTimeout(() => {
    if (setup) {
      err = "Antigravity session startup timed out.";
      stop();
    }
  }, 45000);
  function applyEffort() {
    if (!effort) return start();
    expected = 6;
    rpc(6, "session/set_config_option", {
      sessionId,
      configId: "thought_level",
      value: effort,
    });
  }
  function start() {
    setup = false;
    clearTimeout(timer);
    if (onStep && mode !== "plan") finishChanges = watchChanges(step, { cwd });
    expected = 5;
    rpc(5, "session/prompt", {
      sessionId,
      prompt: [{ type: "text", text: prompt }],
    });
  }
  try {
    rpc(1, "initialize", { protocolVersion: 1, clientCapabilities: {} });
    for await (const line of createInterface({ input: child.stdout })) {
      signal.throwIfAborted();
      let msg;
      try {
        msg = JSON.parse(line);
      } catch {
        continue;
      }
      if (msg.method) {
        const p = msg.params || {};
        if (msg.id != null) {
          if (
            msg.method === "session/request_permission" &&
            p.sessionId === sessionId
          ) {
            const result = await permissionReply(
              p,
              mode,
              role === "improve" ? null : ask,
              process.platform,
              (reason) => {
                deniedReason = reason;
              },
              manualCommands,
              permissionScope,
            );
            signal.throwIfAborted();
            if (result.outcome.outcome === "cancelled") denied = true;
            send({ id: msg.id, result });
          } else
            send({
              id: msg.id,
              error: { code: -32601, message: "Unsupported client request" },
            });
          continue;
        }
        if (
          setup ||
          msg.method !== "session/update" ||
          p.sessionId !== sessionId
        )
          continue;
        const u = p.update || {};
        if (u.sessionUpdate === "usage_update") {
          windowUsage = { context_used: u.used, context_limit: u.size };
          continue;
        }
        if (u.sessionUpdate === "agent_thought_chunk") {
          onThinking?.(u.summary || "");
          continue;
        }
        if (
          u.sessionUpdate === "agent_message_chunk" &&
          u.content?.type === "text"
        ) {
          answer += u.content.text;
          update(answer);
        }
        if (["tool_call", "tool_call_update"].includes(u.sessionUpdate)) {
          const prior = calls.get(u.toolCallId);
          const tool = { ...prior, ...u };
          calls.set(u.toolCallId, tool);
          const detail =
            tool.locations?.[0]?.path ||
            tool.rawInput?.file_path ||
            tool.rawInput?.AbsolutePath ||
            tool.rawInput?.TargetFile ||
            tool.rawInput?.CommandLine ||
            tool.rawInput?.command ||
            tool.title ||
            "";
          const title =
            {
              read: "Reading file",
              edit: "Editing file",
              execute: "Running command",
              search: "Searching",
            }[tool.kind] || "Tool";
          if (
            !prior ||
            (detail &&
              detail !== prior.display &&
              tool.status !== "completed" &&
              tool.status !== "failed")
          ) {
            tool.display = detail;
            if (answer && !answer.endsWith("\n")) answer += "\n\n";
            step({ title, detail: String(detail), eventId: u.toolCallId });
          }
          if (["completed", "failed"].includes(tool.status)) {
            finishChanges?.flush();
            if (
              ![...calls.values()].some((c) =>
                ["pending", "in_progress"].includes(c.status),
              )
            )
              onThinking?.();
          }
        }
        continue;
      }
      if (msg.id !== expected) continue;
      if (msg.error)
        throw Error(
          (expected === 2 && id
            ? "Could not resume Antigravity. Use /detach. "
            : "") + msg.error.message,
        );
      const r = msg.result || {};
      if (expected === 1) {
        expected = 2;
        rpc(2, id ? "session/load" : "session/new", {
          cwd: guardedCwd,
          mcpServers: [],
          ...(id ? { sessionId: id } : {}),
        });
      } else if (expected === 2) {
        sessionId = r.sessionId || id;
        if (!sessionId || (id && id !== sessionId))
          throw Error("Invalid Antigravity session.");
        actual = model || r.models?.currentModelId || "default";
        expected = 3;
        rpc(3, "session/set_mode", {
          sessionId,
          modeId:
            { plan: "plan", edits: "accept-edits", auto: "auto" }[mode] ||
            "default",
        });
      } else if (expected === 3) {
        if (model) {
          expected = 4;
          rpc(4, "session/set_model", { sessionId, modelId: model });
        } else applyEffort();
      } else if (expected === 4) applyEffort();
      else if (expected === 6) {
        if (
          r.configOptions?.find((o) => o.id === "thought_level")
            ?.currentValue !== effort
        )
          throw Error(
            "Antigravity did not accept this effort. Use /effort default.",
          );
        actual = actual.replace(
          /-(none|minimal|low|medium|high|xhigh|max|ultra|persistent)$/,
          "-" + effort,
        );
        start();
      } else {
        if (denied && !answer.trim())
          throw Error(
            deniedReason ||
              "Permission declined. Antigravity stopped without a reply.",
          );
        if (r.stopReason !== "end_turn" || !answer.trim())
          throw Error(
            "Antigravity ended without a complete reply (" +
              (r.stopReason || "no output") +
              "). Check /doctor.",
          );
        if (r.usage)
          usage = {
            input_tokens: r.usage.inputTokens,
            output_tokens: r.usage.outputTokens,
            total_tokens: r.usage.totalTokens,
            cached_input_tokens:
              r.usage.cachedReadTokens ?? r.usage.cachedInputTokens,
            ...windowUsage,
          };

        return {
          a: "agy",
          model: actual,
          text: answer.trim(),
          nativeId: sessionId,
          steps,
          usage: usage ?? windowUsage,
        };
      }
    }
    signal.throwIfAborted();
    throw Error(
      err || "Antigravity disconnected. Check /doctor and agy acp --help.",
    );
  } finally {
    clearTimeout(timer);
    signal.removeEventListener("abort", stop);

    finishChanges?.();
    child.stdin.end();
    stop();
  }
}
