import { codexModels, agyModels } from "./effort.mjs";
import { agyTurn } from "./agy-turn.mjs";
import { launch, watchChanges } from "./activity.mjs";
import { stopGroup } from "../core/controls.mjs";
import { codexTurn } from "./codex-turn.mjs";
import { cliFlags, claudeControl } from "./interaction.mjs";
import { policy } from "../core/project.mjs";
import { redact } from "../core/tools.mjs";
import { envFor, root as claudeHome } from "./profiles.mjs";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { spawn, execFile } from "node:child_process";
import { promisify } from "node:util";
import { createInterface } from "node:readline";
import { account } from "./account.mjs";
export const agents = ["codex", "claude", "gemini", "agy", "free"];
import { includeLocalProviders, detect } from "./providers.mjs";
includeLocalProviders();
export const installed = [];
export function refreshProviders() {
  installed.splice(0, installed.length, ...agents.filter((a) => detect(a)));
}
refreshProviders();
export const exec = async (a, args, raw = false, signal, cwd) => {
  const output = (
    await promisify(execFile)(a, args, {
      ...(cwd ? { cwd } : {}),
      signal,
      env: envFor(a),
      timeout: 15000,
      maxBuffer: 2000000,
    })
  ).stdout;
  return raw ? output : output.trim();
};
export async function limits(a, signal) {
  if (a === "free")
    return "Quota varies by upstream. See the Custom Gateway dashboard.";
  if (a === "agy")
    return (await exec(a, ["-p", "/usage"], false, signal)) || "No report";
  if (a !== "codex")
    return (
      "Account quota unavailable via this adapter. See native " +
      (a === "claude" ? "/usage or your model provider." : "/stats.")
    );
  const r = await account("account/rateLimits/read", signal);
  const groups = Object.values(r.rateLimitsByLimitId || {});
  if (!groups.length && r.rateLimits) groups.push(r.rateLimits);
  return (
    groups
      .flatMap((g) =>
        [g.primary, g.secondary]
          .filter((w) => w && Number.isFinite(w.usedPercent))
          .map(
            (w) =>
              (g.limitName || g.limitId || "Codex") +
              " · " +
              (w.windowDurationMins
                ? w.windowDurationMins / 60 + "h"
                : "window") +
              " · " +
              w.usedPercent +
              "% used" +
              (w.resetsAt
                ? " · resets " + new Date(w.resetsAt * 1000).toLocaleString()
                : ""),
          ),
      )
      .join("\n") || "No quota windows reported"
  );
}
export async function models(a) {
  if (a === "codex") return (await codexModels()).map((x) => x.model);
  if (["claude", "free", "gemini"].includes(a)) {
    const google = a === "gemini";
    const keys = google
      ? ["GEMINI_MODEL"]
      : [
          "ANTHROPIC_MODEL",
          "ANTHROPIC_DEFAULT_OPUS_MODEL",
          "ANTHROPIC_DEFAULT_SONNET_MODEL",
          "ANTHROPIC_DEFAULT_HAIKU_MODEL",
        ];
    const names = keys.map((k) => process.env[k]);
    const configs = google
      ? [
          path.join(os.homedir(), ".gemini/settings.json"),
          ".gemini/settings.json",
        ]
      : [
          path.join(claudeHome, "settings.json"),
          ".claude/settings.json",
          ".claude/settings.local.json",
        ];
    for (const file of configs) {
      try {
        const stat = fs.lstatSync(file);
        if (!stat.isFile() || stat.size > 256000) continue;
        const data = JSON.parse(fs.readFileSync(file, "utf8"));
        names.push(
          data.model?.name ?? data.model,
          ...keys.map((k) => data.env?.[k]),
        );
        if (Array.isArray(data.availableModels))
          names.push(...data.availableModels);
      } catch {}
    }
    const bin = google ? "gemini" : "claude";
    try {
      const help = await exec(bin, ["--help"], false, undefined, os.tmpdir());
      if (/^\s+models\s+.*list/im.test(help)) {
        const result = await exec(bin, ["models", "list"], false, undefined, os.tmpdir());
        names.push(...(result.match(/\b(?:gemini|claude)-[\w.-]+/gi) || []));
      }
    } catch {}
    return [
      ...new Set(
        [
          ...names,
          ...(google ? ["auto", "pro", "flash"] : ["sonnet", "opus", "haiku"]),
        ].filter(
          (v) =>
            typeof v === "string" && /^[a-zA-Z0-9][\w.:/+-]{0,180}$/.test(v),
        ),
      ),
    ];
  }
  return agyModels();
}
const types = {
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  gif: "image/gif",
  webp: "image/webp",
  mp3: "audio/mpeg",
  m4a: "audio/mp4",
  wav: "audio/wav",
  ogg: "audio/ogg",
  flac: "audio/flac",
  aac: "audio/aac",
};
export function attach(input) {
  const f = fs.realpathSync(
    input
      .trim()
      .replace(/^['"]|['"]$/g, "")
      .replace(/\\ /g, " ")
      .replace(/^~\//, os.homedir() + "/"),
  );
  const type = types[path.extname(f).slice(1).toLowerCase()];
  policy().assert(f);
  const stat = fs.statSync(f);
  if (!type || !stat.isFile() || !stat.size || stat.size > 20 * 1024 ** 2)
    throw Error("Choose a nonempty image or audio file up to 20 MiB.");
  return { f, type };
}
export function request(a, model, text, files) {
  const flags = model ? ["--model", model] : [];
  const google = ["agy", "gemini"].includes(a);
  if (!google && files.some((x) => x.type.startsWith("audio")))
    throw Error(
      "Audio needs Gemini or Antigravity with audio support. Switch agents or /clear.",
    );
  if (google && files.length) {
    const paths = files.map((x) => path.relative(process.cwd(), x.f));
    if (paths.some((x) => x.startsWith("../")))
      throw Error(
        "Put Google attachments inside this project so read_file can access them.",
      );
    text =
      "First use read_file on each of these media paths. If unsupported or inaccessible, report that and stop. Never infer their contents from filenames.\n" +
      JSON.stringify(paths) +
      "\n" +
      text;
  }
  if (a === "codex")
    return [
      [
        "exec",
        "--json",
        "--sandbox",
        "workspace-write",
        "--skip-git-repo-check",
        ...flags,
        ...files.flatMap((x) => ["--image", x.f]),
        "-",
      ],
      text,
    ];
  if (a === "gemini")
    return [
      [
        "--output-format",
        "stream-json",
        ...flags,
        "-p",
        "Follow the current request from stdin.",
      ],
      text,
    ];
  const args = [
    "--input-format",
    "stream-json",
    "--output-format",
    "stream-json",
    ...flags,
  ];
  if (a === "agy")
    return [
      args,
      JSON.stringify({ event: "user", message: { content: text } }) + "\n",
    ];
  const content = files.map(({ f, type }) => ({
    type: "image",
    source: {
      type: "base64",
      media_type: type,
      data: fs.readFileSync(f, "base64"),
    },
  }));
  content.push({ type: "text", text });
  return [
    ["-p", "--verbose", "--include-partial-messages", ...args],
    JSON.stringify({ type: "user", message: { role: "user", content } }) + "\n",
  ];
}
export function toolStep(name, input) {
  if (typeof input === "string") {
    try {
      input = JSON.parse(input);
    } catch {
      input = { path: input, command: input };
    }
  }
  const n = String(name || "tool");
  const args = input && typeof input === "object" ? input : {};
  const cmd =
    args.command_line || args.command || args.CommandLine || args.cmd || "";
  const file =
    args.AbsolutePath ||
    args.TargetFile ||
    args.target_file ||
    args.absolute_path ||
    args.file_path ||
    args.path ||
    args.Path ||
    args.filePath ||
    args.file ||
    "";
  const query = args.Query || args.query || args.pattern || args.search || "";
  if (/^(agent|task)$/i.test(n))
    return {
      title: "Delegating",
      detail: String(
        args.description || args.name || args.subagent_type || "Agent task",
      ),
    };
  if (/^sendmessage$/i.test(n))
    return {
      title: "Messaging",
      detail:
        [args.recipient || args.to, args.summary].filter(Boolean).join(" · ") ||
        "Agent",
    };
  if (/^taskoutput$/i.test(n))
    return { title: "Waiting for agent", detail: String(args.task_id || "") };
  if (n.toLowerCase() === "skill")
    return { title: "Skill", detail: String(args.skill || args.name || "") };
  if (/list_dir|list_files|^ls$/i.test(n))
    return {
      title: "Listing directory",
      detail: String(args.DirectoryPath || args.directory || file || "."),
    };
  if (/read|view|cat/i.test(n))
    return {
      title: "Reading file",
      detail: file
        ? path.isAbsolute(String(file))
          ? path.relative(process.cwd(), String(file))
          : String(file)
        : "",
    };
  if (/edit|write|patch|replace/i.test(n))
    return {
      title: "Editing file",
      detail: file
        ? path.isAbsolute(String(file))
          ? path.relative(process.cwd(), String(file))
          : String(file)
        : "",
    };
  if (/bash|exec|command|shell|run/i.test(n))
    return {
      title: args.toolSummary || "Running command",
      detail: cmd ? "$ " + String(cmd).replace(/\s+/g, " ").slice(0, 100) : "",
    };
  if (/grep|search|find|glob/i.test(n))
    return {
      title: "Searching",
      detail: String(query || file || "").slice(0, 100),
    };
  return {
    title: n,
    detail: String(file || cmd || query || "")
      .replace(/\s+/g, " ")
      .slice(0, 100),
  };
}
export function run(
  a,
  model,
  prompt,
  files,
  signal,
  update,
  role = "chat",
  options,
) {
  if (options && a === "codex")
    return codexTurn({ model, prompt, files, signal, update, ...options });
  const [args, input] = request(a, model, prompt, files);
  if (a === "agy" && options?.ask)
    return agyTurn({
      model,
      prompt: JSON.parse(input).message.content,
      role,
      signal,
      update,
      ...options,
    });
  const duplex = options && (a === "claude" || a === "free");
  if (options) {
    args.push(...cliFlags(a, options.mode, options.id));
    if (options.effort) args.push("--effort", options.effort);
    if (duplex) {
      args.push("--permission-prompt-tool", "stdio");
      if (role === "improve") args.push("--tools", "");
    }
  }

  return new Promise((resolve, reject) => {
    const [bin, argv] = launch(
      a === "free" ? "claude" : a,
      args,
      options?.mode,
      process.platform,
      options?.cwd,
    );
    const finishChanges =
      options?.onStep && options.mode !== "plan"
        ? watchChanges((step) => recordStep(step), { cwd: options?.cwd })
        : undefined;
    const p = spawn(bin, argv, {
      cwd: options?.cwd || process.cwd(),
      detached: true,
      env: envFor(a),
    });
    let text = "",
      activity = "",
      err = "",
      failure = "",
      usage,
      actual = model,
      partial = false;
    let replyStart = 0;
    const steps = [];
    const toolBlocks = new Map();
    const seenTools = new Set();
    const tool = (id, name, input) => {
      if (id && seenTools.has(id)) return;
      if (id) seenTools.add(id);
      recordStep(toolStep(name, input), id);
    };
    const recordStep = (step, toolId) => {
      if (!step?.title) return;
      const last = steps.at(-1);
      if (
        !toolId &&
        !step.lines &&
        last &&
        last.title === step.title &&
        last.detail === step.detail
      )
        return;
      const previous = text.slice(replyStart).split("```tria-edit")[0].trim();
      if (previous && options?.onThinking)
        options.onStep?.({ title: "Progress", detail: previous });
      if (text && !text.endsWith("\n\n")) text += "\n\n";
      replyStart = text.length;
      steps.push(step);
      if (steps.length > 40) steps.shift();
      activity = step.title + (step.detail ? " " + step.detail : "");
      options?.onStep?.(step);
    };
    const stop = () => stopGroup(p);
    signal.addEventListener("abort", stop, { once: true });
    p.on("error", (e) => {
      finishChanges?.();
      signal.removeEventListener("abort", stop);
      reject(e);
    });
    p.stdin.on("error", () => {});
    let nativeId = options?.id,
      controls = Promise.resolve();
    if (duplex) p.stdin.write(input);
    else p.stdin.end(input);
    p.stderr
      .setEncoding("utf8")
      .on("data", (s) => (err = (err + s).slice(-2500)));
    createInterface({ input: p.stdout }).on("line", (line) => {
      let o;
      try {
        o = JSON.parse(line);
      } catch {
        return;
      }
      const t = o.type || o.event;
      if (o.session_id) nativeId = o.session_id;
      if (o.conversation_id) nativeId = o.conversation_id;
      if (duplex && t === "control_request") {
        controls = controls
          .then(async () => {
            const response = await claudeControl(
              o.request,
              options.ask,
              options.mode,
              options.manualCommands,
              options.permissionScope,
            );
            p.stdin.write(
              JSON.stringify({
                type: "control_response",
                response: {
                  subtype: "success",
                  request_id: o.request_id,
                  response,
                },
              }) + "\n",
            );
          })
          .catch((e) => {
            failure = e.message;
            stop();
          });
        return;
      }
      if (
        t === "tool_result" ||
        t === "user" ||
        o.step_update?.status === "completed"
      )
        finishChanges?.flush();
      if (duplex && t === "result") p.stdin.end();
      if (typeof o.model === "string") actual = o.model;
      if (t === "item.started" && o.item?.type === "command_execution")
        recordStep(toolStep("command", { command: o.item.command }));
      if (t === "item.completed" && o.item?.type === "file_change")
        for (const c of o.item.changes || [])
          recordStep(toolStep("edit", { path: c.path }));
      if (t === "item.completed" && o.item?.type === "agent_message")
        text += o.item.text + "\n";
      if (t === "turn.completed") usage = o.usage;
      if (t === "turn.failed" || t === "error")
        failure =
          (typeof o.error === "string" ? o.error : o.error?.message) ||
          o.message ||
          "Agent error";
      if (t === "message" && o.role === "assistant") text += o.content || "";
      if (t === "thought" || t === "thinking") {
        options?.onThinking?.(o.summary || "");
        return;
      }
      if (
        t === "system" &&
        ["task_started", "task_progress", "task_notification"].includes(
          o.subtype,
        )
      ) {
        recordStep({
          title:
            o.subtype === "task_notification"
              ? "Agent finished"
              : "Agent working",
          detail: o.description || o.summary || o.last_tool_name || "",
        });
        return;
      }
      if (
        t === "tool_result" ||
        (t === "user" &&
          o.message?.content?.some?.((c) => c.type === "tool_result"))
      ) {
        options?.onThinking?.();
      }
      if (t === "tool_use")
        recordStep(toolStep(o.tool_name || o.name, o.parameters || o.input));
      if (t === "stream_event") {
        const event = o.event;
        const block = event?.content_block;
        const key = (o.parent_tool_use_id || "main") + ":" + event?.index;
        if (
          block?.type === "thinking" ||
          event?.delta?.type === "thinking_delta"
        ) {
          options?.onThinking?.(event?.delta?.summary || "");
          return;
        }
        if (block?.type === "tool_use")
          toolBlocks.set(key, { ...block, json: "" });
        const pending = toolBlocks.get(key);
        if (pending && event.delta?.type === "input_json_delta")
          pending.json += event.delta.partial_json || "";
        if (pending && event.type === "content_block_stop") {
          toolBlocks.delete(key);
          let input = pending.input;
          try {
            if (pending.json) input = JSON.parse(pending.json);
          } catch {
            return;
          }
          tool(pending.id, pending.name, input);
        }
      }
      if (t === "stream_event" && o.event?.delta?.type === "text_delta") {
        partial = true;
        if (!o.parent_tool_use_id) text += o.event.delta.text;
      }
      if (t === "assistant") {
        for (const c of o.message?.content || []) {
          if (c.type === "thinking") {
            if (!partial) options?.onThinking?.();
            continue;
          }
          if (c.type === "tool_use") tool(c.id, c.name, c.input);
          else if (!partial && c.text && !o.parent_tool_use_id) text += c.text;
        }
      }
      if (t === "step_update") {
        const su = o.step_update || {};
        if (su.step_type === "agent_response") text += su.text_delta || "";
        else if (["thinking", "thought", "reasoning"].includes(su.step_type)) {
          options?.onThinking?.(su.summary || "");
          return;
        } else if (
          su.step_type === "tool_call" ||
          su.step_type === "tool_use" ||
          su.tool_name ||
          su.tool_call
        )
          recordStep(
            toolStep(
              su.tool_name || su.tool_call?.name || su.name || su.step_type,
              su.tool_call?.arguments ||
                su.tool_call?.input ||
                su.tool_arguments ||
                su.tool_args ||
                su.tool_input ||
                su.input ||
                su.arguments ||
                su.args ||
                su.params ||
                su,
            ),
          );
        else if (su.summary || su.title)
          recordStep({
            title: String(su.title || su.step_type),
            detail: String(su.summary || "").slice(0, 100),
          });
      }
      if (t === "result") {
        finishChanges?.();
        const r = a === "agy" ? o.result : o;
        usage = r?.usage || r?.stats;
        if (r?.conversation_id) nativeId = r.conversation_id;
        if (r?.is_error || r?.status === "ERROR" || r?.status === "error")
          failure = r.error?.message || r.error || r.result || "Agent failed";
        else if (r?.response || typeof r?.result === "string")
          text = r.response || r.result;
        if (r?.modelUsage) actual = Object.keys(r.modelUsage).join(", ");
      }
      update(
        (t === "result" ? text : text.slice(replyStart)) ||
          (options?.onStep ? "Working…" : activity || "Working…"),
      );
    });
    p.on("close", (code) => {
      finishChanges?.();
      signal.removeEventListener("abort", stop);
      if (signal.aborted)
        return reject(Error("Stopped. Check for partial edits."));
      if (code !== 0 || !text.trim() || failure)
        return reject(
          Error(
            redact(failure || err || "No reply. Check CLI version and login."),
          ),
        );
      resolve({
        a,
        model: actual || "default",
        text: text.trim(),
        usage,
        nativeId,
        steps,
      });
    });
  });
}
export function meter(u) {
  if (!u) return "no token report";
  const pairs = [
    ["in", u.input_tokens ?? u.input],
    ["out", u.output_tokens ?? u.output],
    [
      "cached",
      u.cached_input_tokens ??
        u.cache_read_input_tokens ??
        u.cache_read_tokens ??
        u.cached,
    ],
    ["total", u.total_tokens ?? u.total],
  ];
  return (
    pairs
      .filter(([, v]) => Number.isFinite(v))
      .map(([k, v]) => k + " " + v.toLocaleString())
      .join("  ") || "no token report"
  );
}
