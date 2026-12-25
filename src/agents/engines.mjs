import { apiInfo, apiTurn } from "./api.mjs";
import { quotaReport } from "../core/usage.mjs";
import { codexModels, agyModels } from "./effort.mjs";
import { agyTurn } from "./agy-turn.mjs";
import { geminiTurn } from "./gemini-turn.mjs";
import {guardedSpawn} from "./guard.mjs";
import { watchChanges } from "./activity.mjs";
import { stopGroup } from "../core/controls.mjs";
import { codexTurn } from "./codex-turn.mjs";
import { cliFlags, claudeControl } from "./interaction.mjs";
import { policy } from "../core/project.mjs";
import { redact } from "../core/tools.mjs";
import { envFor, root as claudeHome } from "./profiles.mjs";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { execTool } from "../core/process.mjs";
import { createInterface } from "node:readline";
import { account } from "./account.mjs";
export const agents = ["codex", "claude", "gemini", "agy", "free", "api"];
import { includeLocalProviders, detect } from "./providers.mjs";
includeLocalProviders();
export const installed = [];
export function refreshProviders() {
  installed.splice(0, installed.length, ...agents.filter((a) => a === "api" ? !!apiInfo() : detect(a)));
}
refreshProviders();
export const exec = async (a, args, raw = false, signal, cwd) => {
  const output = (
    await execTool(a, args, {
      ...(cwd ? { cwd } : {}),
      signal,
      env: envFor(a, cwd),
      timeout: 15000,
      maxBuffer: 2000000,
    })
  ).stdout;
  return raw ? output : output.trim();
};
export async function quotaData(a,signal){
  if(a==="codex")return account("account/rateLimits/read",signal);
  if(a==="agy")return JSON.parse(await exec(a,["usage","--json"],false,signal,os.tmpdir()));
  throw Error("Account limits are not available for this provider.");
}
export async function limits(a, signal, width) {
  if (a === "api") return "Check your API provider dashboard for quotas.";
  if (a === "free") return "Check the Custom Gateway dashboard for quota.";
  if(a==="agy"||a==="codex")return quotaReport(a,await quotaData(a,signal),width);
  return a === "claude"
    ? "Check /usage in Claude Code for account limits."
    : "Check /stats in Gemini CLI for account limits.";
}
const modelDiscoveryCache = new Map();
const MODEL_CACHE_TTL_MS = 5 * 60 * 1000;

export async function models(a, signal) {
  if (a === "api") return apiInfo() ? [apiInfo().model] : [];
  if (a === "codex") return (await codexModels()).map((x) => x.model);
  if (["claude", "free", "gemini"].includes(a)) {
    const cached = modelDiscoveryCache.get(a);
    if (cached && Date.now() - cached.at < MODEL_CACHE_TTL_MS)
      return cached.list;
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
      const help = await exec(bin, ["--help"], false, signal, os.tmpdir());
      if (/^\s+models\s+.*list/im.test(help)) {
        const result = await exec(bin, ["models", "list"], false, signal, os.tmpdir());
        names.push(...(result.match(/\b(?:gemini|claude)-[\w.:-]+/gi) || []));
      }
    } catch (e) {
      signal?.throwIfAborted?.();
    }
    const list = [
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
    modelDiscoveryCache.set(a, { list, at: Date.now() });
    return list;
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
    if (paths.some((x) => path.isAbsolute(x) || x.startsWith(".."+path.sep)))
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
export async function run(
  a,
  model,
  prompt,
  files,
  signal,
  update,
  role = "chat",
  options,
) {
  if (a === "api") return apiTurn(model,prompt,files,signal,options);
  if (options && a === "codex")
    return codexTurn({ model, prompt, files, signal, update, ...options });
  const [args, input] = request(a, model, prompt, files);
  if (options?.onPrompt && (a === "agy" || a === "gemini")) {
    const actual = a === "agy" ? JSON.parse(input).message.content : args.at(-1) + input;
    options.onPrompt(actual);
  }
  if (a === "agy" && options?.ask)
    return agyTurn({
      model,
      prompt: JSON.parse(input).message.content,
      role,
      signal,
      update,
      ...options,
    });
  if (a === "gemini" && options?.ask)
    return geminiTurn({
      model,
      prompt: input,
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

  let text = "",
    activity = "",
    err = "",
    failure = "",
    usage,
    claudeWindow,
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
  // Record the initial files before a fast CLI can change them.
  const finishChanges = options?.onStep && options.mode !== "plan"
    ? await watchChanges(recordStep, { cwd: options?.cwd, cooperative: true })
    : undefined;
  return new Promise((resolve, reject) => {
    let p;
    try {
      signal.throwIfAborted();
      ({child:p}=guardedSpawn(a==="free"?"claude":a,args,options?.mode,{cwd:options?.cwd,env:envFor(a,options?.cwd)}));
    } catch(error){
      finishChanges?.();
      throw error;
    }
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
      if(a==="claude" && t==="rate_limit_event" && o.rate_limit_info){
        const {rateLimitType,utilization,resetsAt,status}=o.rate_limit_info;
        if(typeof rateLimitType==="string" && Number.isFinite(resetsAt))
          claudeWindow={rateLimitType,utilization,status,resetsAt};
      }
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
        if(a==="claude" && claudeWindow)usage={...usage,claudeWindow};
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
