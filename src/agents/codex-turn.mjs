import { preview, watchChanges } from "./activity.mjs";
import { stopGroup } from "../core/controls.mjs";
import { spawn } from "../core/process.mjs";
import { createInterface } from "node:readline";
import { envFor } from "./profiles.mjs";
import { codexPolicy, hasBlockedPath, permission, questions, mcpForm } from "./interaction.mjs";

export async function codexReply(
  method,
  p,
  mode,
  ask,
  manualCommands = false,
  scopeOpts,
) {
  if (method === "item/tool/requestUserInput") {
    const replies = await questions(p.questions, ask);
    return {
      answers: Object.fromEntries(
        p.questions.map((q, i) => [q.id, { answers: replies[i] }]),
      ),
    };
  }
  if (
    [
      "item/fileChange/requestApproval",
      "item/commandExecution/requestApproval",
    ].includes(method)
  ) {
    const blocked =
      mode === "plan" &&
      hasBlockedPath(p?.locations, p?.rawInput || p);
    const permit =
      !blocked &&
      (mode !== "plan" ||
        (manualCommands &&
          method === "item/commandExecution/requestApproval")) &&
      (await permission(ask, method, p, scopeOpts));
    return { decision: permit ? "accept" : "decline" };
  }
  if (method === "item/permissions/requestApproval") {
    const granted =
      mode !== "plan" &&
      (await permission(ask, "additional permissions", p, scopeOpts));
    return { permissions: granted ? p.permissions : {}, scope: "turn" };
  }
  if (method === "mcpServer/elicitation/request") return mcpForm(p, ask);
  throw Object.assign(Error("Unsupported app-server request: " + method), {
    code: -32601,
  });
}
export async function codexTurn({
  model,
  effort,
  prompt,
  files,
  signal,
  update,
  onStep,
  onThinking,
  onThreadUsage,
  ask,
  mode,
  manualCommands,
  id,
  permissionScope,
  cwd,
}) {
  signal.throwIfAborted();
  const proc = spawn("codex", ["app-server"], {
    cwd: cwd || process.cwd(),
    env: envFor("codex", cwd),
    detached: true,
  });
  let error = "",
    actual = model,
    threadId,
    answer = "",
    partial = "",
    activity = "",
    usage,
    stage = 1;
  const emit = () => {
    update(partial || (onStep ? "Working…" : activity || "Working…"));
  };
  const changes = new Map();
  const steps = [];
  const pushStep = (title, detail, lines) => {
    const step = {
      title,
      lines,
      detail: String(detail || ""),
    };
    const last = steps.at(-1);
    if (
      !lines &&
      last &&
      last.title === step.title &&
      last.detail === step.detail
    )
      return;
    steps.push(step);
    if (steps.length > 40) steps.shift();
    partial = "";
    activity = title + (step.detail ? " " + step.detail : "");
    onStep?.(step);
  };
  // Shell commands can write files without emitting a fileChange item.
  const commands = new Set();
  let finishCommands;
  const stop = () => stopGroup(proc);
  proc.on("error", (e) => {
    error = e.message;
  });
  proc.stdin.on("error", () => {});
  proc.stderr.on("data", (b) => {
    error = (error + b).slice(-800);
  });
  signal.addEventListener("abort", stop, { once: true });
  const send = (obj) => proc.stdin.write(JSON.stringify(obj) + "\n");
  const rpc = (method, params) => send({ id: stage, method, params });
  const watch = setTimeout(() => {
    if (stage < 3) stop();
  }, 30000);
  try {
    rpc("initialize", {
      clientInfo: { name: "tria", version: "0.8.0-beta.2" },
      capabilities: { experimentalApi: true },
    });
    for await (const line of createInterface({ input: proc.stdout })) {
      signal.throwIfAborted();
      let msg;
      try {
        msg = JSON.parse(line);
      } catch {
        continue;
      }
      const p = msg.params || {};
      if (msg.method && msg.id != null) {
        if (p.itemId && changes.has(p.itemId))
          p.changes = changes.get(p.itemId);
        try {
          const result = await codexReply(
            msg.method,
            p,
            mode,
            ask,
            manualCommands,
            permissionScope,
          );
          send({ id: msg.id, result });
        } catch (err) {
          if (err?.code !== -32601) throw err;
          send({
            id: msg.id,
            error: { code: -32601, message: err.message },
          });
        }
        continue;
      }
      if (msg.error) throw Error(msg.error.message);
      if (msg.id === stage) {
        stage++;
        if (stage === 2) {
          send({ method: "initialized" });
          rpc(id ? "thread/resume" : "thread/start", {
            ...(id ? { threadId: id } : {}),
            config: { "features.default_mode_request_user_input": true },
            cwd: cwd || process.cwd(),
            ...(model ? { model } : {}),
            ...codexPolicy(manualCommands ? "manual" : mode),
          });
        } else if (stage === 3) {
          threadId = msg.result.thread.id;
          actual = msg.result.model || model;
          if (id && id !== threadId) throw Error("Unexpected Codex thread.");
          if (mode === "plan" && msg.result.sandbox?.type !== "readOnly")
            throw Error("Codex did not confirm read-only access.");
          rpc("turn/start", {
            threadId,
            ...(effort ? { effort } : {}),
            input: [
              { type: "text", text: prompt, text_elements: [] },
              ...files.map((x) => ({ type: "localImage", path: x.f })),
            ],
          });
        }
        continue;
      }
      if (!threadId || (p.threadId && p.threadId !== threadId)) continue;
      switch (msg.method) {
        case "item/started":
          if (p.item.type === "agentMessage") partial = "";
          if (p.item.type === "fileChange") {
            changes.set(p.item.id, p.item.changes);
            const names = (p.item.changes || [])
              .map((c) => c.path)
              .filter(Boolean);
            for (const f of names) pushStep("Editing file", f);
            if (!names.length) pushStep("Editing files", "");
            emit();
          } else if (p.item.type === "commandExecution") {
            if (onStep && mode !== "plan") {
              commands.add(p.item.id);
              finishCommands ??= await watchChanges(
                ({ title, detail, lines }) => pushStep(title, detail, lines),
                { cwd, cooperative: true },
              );
            }
            const reads =
              p.item.commandActions?.filter(
                (x) => x.type === "read" && x.path,
              ) || [];
            if (reads.length)
              for (const read of reads) pushStep("Reading file", read.path);
            else
              pushStep("Running command", "$ " + (p.item.command || "command"));
            emit();
          } else if (p.item.type === "mcpToolCall") {
            pushStep("Tool: " + (p.item.tool || p.item.server || "mcp"), "");
            emit();
          } else if (p.item.type === "reasoning") {
            onThinking?.();
            activity = "Thinking…";
            emit();
          }
          break;
        case "item/reasoning/summaryTextDelta":
          onThinking?.(p.delta || "", true);
          break;
        case "item/reasoning/textDelta":
        case "item/reasoning/delta":
          break;
        case "item/agentMessage/delta":
          partial += p.delta;
          emit();
          break;
        case "item/completed":
          if (
            p.item.type === "commandExecution" &&
            commands.delete(p.item.id)
          ) {
            finishCommands?.flush();
          }
          if (p.item.type === "fileChange" && p.item.status === "completed") {
            for (const change of p.item.changes?.length
              ? p.item.changes
              : changes.get(p.item.id) || []) {
              const kind = change.kind?.type;
              const lines =
                kind === "add" || kind === "delete"
                  ? String(change.diff || "")
                      .split("\n")

                      .map((line) => (kind === "add" ? "+" : "-") + line)
                  : preview(change.diff);
              if (lines.length) pushStep("File changed", change.path, lines);
            }
          }
          if (p.item.type === "reasoning" && p.item.summary?.length)
            onThinking?.(p.item.summary.join("\n"));
          if (["commandExecution", "mcpToolCall"].includes(p.item.type))
            onThinking?.();
          if (p.item.type === "agentMessage") {
            if (p.item.phase === "commentary") {
              const detail = p.item.text?.split("```tria-edit")[0].trim();
              if (detail) pushStep("Progress", detail);
            } else answer = p.item.text;
          }
          break;
        case "thread/tokenUsage/updated": {
          onThreadUsage?.(p.tokenUsage.total);
          const t = p.tokenUsage.last;
          usage = {
            input_tokens: t.inputTokens,
            output_tokens: t.outputTokens,
            cached_input_tokens: t.cachedInputTokens,
            total_tokens: t.totalTokens,
            context_limit:p.tokenUsage.modelContextWindow,
          };
          break;
        }
        case "turn/completed":
          if (p.turn.status !== "completed")
            throw Error(p.turn.error?.message || "Turn " + p.turn.status);
          return {
            a: "codex",
            model: actual || "default",
            text: answer || partial || "Turn completed without text.",
            usage,
            nativeId: threadId,
            steps,
          };
      }
    }
    throw Error(
      signal.aborted ? "Stopped." : error || "Codex app-server disconnected.",
    );
  } finally {
    finishCommands?.();
    clearTimeout(watch);
    signal.removeEventListener("abort", stop);
    proc.stdin.end();
    stop();
  }
}
