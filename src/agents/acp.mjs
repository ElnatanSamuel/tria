import { createInterface } from "node:readline";
import { watchChanges } from "./activity.mjs";
import { guardedSpawn } from "./guard.mjs";
import { mcpForm, questions } from "./interaction.mjs";
import { envFor } from "./profiles.mjs";
import { stopGroup } from "../core/controls.mjs";

/**
 * Shared ACP (Agent Client Protocol) JSON-RPC stdio runner for Antigravity and Gemini CLI.
 */
export async function runAcpTurn({
  agent,
  label,
  args,
  model,
  defaultModel = "default",
  effort,
  prompt,
  mode,
  modeMap,
  id,
  signal,
  ask,
  onStep,
  onThinking,
  update,
  role,
  permissionScope,
  manualCommands,
  permissionReply,
  missingSessionCode,
  supportsEffort = false,
  supportsSetModel = false,
  ignoreMissingSetMode = false,
  cwd,
}) {
  signal.throwIfAborted();
  let windowUsage = {};
  const { child, cwd: guardedCwd } = guardedSpawn(agent, args, mode, {
    cwd,
    env: envFor(agent, cwd),
  });
  const stop = () => stopGroup(child);
  const send = (data) =>
    child.stdin.write(JSON.stringify({ jsonrpc: "2.0", ...data }) + "\n");
  const rpc = (msgId, method, params) => send({ id: msgId, method, params });

  let sessionId,
    answer = "",
    err = "",
    setup = true,
    usage,
    actual = model || defaultModel,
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
      err = `${label} session startup timed out.`;
      stop();
    }
  }, 45000);

  function applyEffort() {
    if (!supportsEffort || !effort) return start();
    expected = 6;
    rpc(6, "session/set_config_option", {
      sessionId,
      configId: "thought_level",
      value: effort,
    });
  }

  async function start() {
    setup = false;
    clearTimeout(timer);
    if (onStep && mode !== "plan")
      finishChanges = await watchChanges(step, { cwd, cooperative: true });
    signal.throwIfAborted();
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
            ["session/request_user_input", "item/tool/requestUserInput"].includes(
              msg.method,
            ) &&
            Array.isArray(p.questions) &&
            p.questions.length &&
            role !== "improve" &&
            ask
          ) {
            const replies = await questions(p.questions, ask);
            signal.throwIfAborted();
            send({
              id: msg.id,
              result: {
                answers: Object.fromEntries(
                  p.questions.map((q, i) => [
                    q.id || q.question,
                    { answers: replies[i] },
                  ]),
                ),
              },
            });
          } else if (
            ["elicitation/create", "mcpServer/elicitation/request"].includes(
              msg.method,
            ) &&
            role !== "improve" &&
            ask
          ) {
            const result = await mcpForm(p, ask);
            signal.throwIfAborted();
            send({ id: msg.id, result });
          } else if (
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
          } else {
            send({
              id: msg.id,
              error: { code: -32601, message: "Unsupported client request" },
            });
          }
          continue;
        }
        if (setup || msg.method !== "session/update" || p.sessionId !== sessionId)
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
              (!["completed", "failed"].includes(tool.status) || !prior.display))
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
      if (
        expected === 2 &&
        id &&
        (/session not found|unknown session|not supported/i.test(
          msg.error?.message?.trim() || "",
        ) ||
          msg.error?.code === -32601)
      ) {
        throw Object.assign(Error(msg.error?.message || "Session missing"), {
          code: missingSessionCode,
        });
      }
      if (msg.error) {
        if (ignoreMissingSetMode && expected === 3 && msg.error.code === -32601) {
          await applyEffort();
          continue;
        }
        throw Error(
          (expected === 2 && id
            ? `Could not resume ${label}. Use /detach. `
            : "") + msg.error.message,
        );
      }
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
          throw Error(`Invalid ${label} session.`);
        actual = model || r.models?.currentModelId || actual;
        expected = 3;
        rpc(3, "session/set_mode", {
          sessionId,
          modeId: modeMap[mode] || "default",
        });
      } else if (expected === 3) {
        if (supportsSetModel && model) {
          expected = 4;
          rpc(4, "session/set_model", { sessionId, modelId: model });
        } else await applyEffort();
      } else if (expected === 4) {
        await applyEffort();
      } else if (expected === 6) {
        if (
          r.configOptions?.find((o) => o.id === "thought_level")
            ?.currentValue !== effort
        )
          throw Error(
            `${label} did not accept this effort. Use /effort default.`,
          );
        actual = actual.replace(
          /-(none|minimal|low|medium|high|xhigh|max|ultra|persistent)$/,
          "-" + effort,
        );
        await start();
      } else {
        if (denied && !answer.trim())
          throw Error(
            deniedReason ||
              `Permission declined. ${label} stopped without a reply.`,
          );
        if (r.stopReason !== "end_turn" || !answer.trim())
          throw Error(
            `${label} ended without a complete reply (` +
              (r.stopReason || "no output") +
              "). Check /doctor.",
          );
        usage = { ...windowUsage, ...(r.usage || {}) };
        break;
      }
    }
    if (!answer.trim())
      throw Error(err.trim() || `${label} exited without a reply.`);
    return {
      a: agent,
      model: actual,
      id: sessionId,
      text: answer.trim(),
      steps,
      usage,
    };
  } finally {
    clearTimeout(timer);
    finishChanges?.();
    signal.removeEventListener("abort", stop);
    stop();
  }
}
