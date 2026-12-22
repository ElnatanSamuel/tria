#!/usr/bin/env node
import { pasteBlock, display, expand } from "./pastes.mjs";
import VoiceInput from "./VoiceInput.mjs";
import { whisperConfig } from "./whisper.mjs";
import { dictate, appendTranscript } from "./dictation.mjs";
import { BackgroundTasks, commandRoute } from "../core/tasks.mjs";
import { mcp, mcpArgs } from "../core/tools.mjs";
import { selectEffort } from "./effort.mjs";
import { effortLabel, savedEffort } from "../agents/effort.mjs";
import { effortKey } from "../agents/effort.mjs";
import { desktopText, desktopFile } from "../core/desktop.mjs";
import { copyText, copyToClipboard, mouseMode, enterChat, leaveChat } from "./clipboard.mjs";
import { doctor, testMcp, advice } from "../core/diagnostics.mjs";
import { updateInstall } from "../core/update.mjs";
import { beginChanges, sessionFiles, undo } from "../core/changes.mjs";
import { formatRecord } from "../core/record.mjs";
import { createPermissionGuard } from "../agents/permissions.mjs";
import { exportWorkflow, parseWorkflowImport } from "../core/flow-store.mjs";
import { parallelMenu } from "./parallel.mjs";
import { runParallel } from "../core/parallel.mjs";
import { selectionRows, clickedFile } from "./selection.mjs";
import { existingFile, openEditor } from "./links.mjs";
import { workflowMenu, prepareFlow, validName } from "./workflows.mjs";
import { transcript } from "./transcript.mjs";
import { fileLink, linkMarkdown, styleLinks } from "./links.mjs";
import { checkpoint } from "../core/checkpoint.mjs";
import {
  queuedAccess,
  savedAccess,
  cycle,
  primary,
  slashMatches,
  moveSelection,
} from "../core/controls.mjs";
import { fileURLToPath } from "node:url";
import Dialog, { dialogLayout } from "./Dialog.mjs";
import { openGoogle } from "../agents/setup.mjs";
import { modes, supported, cliFlags } from "../agents/interaction.mjs";
import { runWorkflow, nativeKey } from "../core/workflow.mjs";
import { createMenus } from "./menus.mjs";
import { providers, installProvider } from "../agents/providers.mjs";
import { refreshProviders } from "../agents/engines.mjs";
import { Message, Status, FilesPane } from "./Chat.mjs";
import { policy, exclude, tree } from "../core/project.mjs";
import {authState,logoutProvider} from "../agents/auth-state.mjs";
import { authenticate, hasRtk } from "../agents/setup.mjs";
import { discard, paste, receive, desktopAttachment, pastedImage } from "../core/media.mjs";
import {
  commands,
  settingsCommands,
  skills,
  roles,
  stages,
  readDoc,
} from "../core/tools.mjs";
import { usageReport, tokenLine, tokens, spent, checkBudget } from "../core/usage.mjs";
import { inspect } from "../agents/manual.mjs";
import { claudeRoute, gatewayConfigured } from "../agents/profiles.mjs";
import React, { useState, useEffect, useMemo } from "react";
import { render, Box, Text, useInput, useApp } from "ink";
import TextInput from "./Prompt.mjs";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import { openSpecialists, resolveAgents, specialistMenu, parallelProfiles } from "./specialists.mjs";
import {detectEditors} from "./editors.mjs";
import { desktopModels,voiceOptions,setAgyContext,studioSnapshot, handleStudioAction } from "./studio.mjs";
import { openProject } from "../core/store.mjs";
import path from "node:path";

import { stripVTControlCharacters as clean } from "node:util";
import chalk from "chalk";
import { highlight } from "cli-highlight";
import { marked } from "marked";
import {
  agents,
  installed,
  attach,
  limits,
  models,
  exec,
} from "../agents/engines.mjs";
process.umask(0o077);
const { db, save, savePreferences, refreshFlows } = openProject();
const library = openSpecialists();
if (!process.env.TRIA_IDE && db.editor && detectEditors().includes(db.editor)) process.env.TRIA_IDE = db.editor;
let activated = null;
let handoffError = "";
let session = { turns: [], notes: "" };
const attachmentIds=new WeakMap();
function attachmentId(item){if(!attachmentIds.has(item))attachmentIds.set(item,crypto.randomUUID());return attachmentIds.get(item)}
const enterWorkspace=process.argv[2]==="--desktop-worker" && process.argv[3]==="--local-chat" ? localWorkspaces():null;
enterWorkspace?.(session);
let controller,
  seq = 0,
  pending;
const rtk = hasRtk();
db.roles ??= {};
db.flows ??= {};
let onPermissionError = null;
const permissionGuard = createPermissionGuard(db, save, (e) =>
  onPermissionError ? onPermissionError(e) : process.stderr.write("Permissions: " + e.message + "\n"),
);
const [purple, mint] = ["#8be4dd", "#b9b4ff"];
const safe = (s) => clean(String(s)).replace(/[\x00-\x08\x0b-\x1f\x7f]/g, "");
function format(s) {
  try {
    return marked
      .lexer(safe(s))
      .map((t) => {
        if (t.type === "code")
          return (
            "\n" +
            highlight(t.text, {
              language: t.lang?.split(" ")[0],
              ignoreIllegals: true,
            }) +
            "\n"
          );
        if (t.type === "hr") return chalk.dim("───") + "\n";
        if (t.type === "heading")
          return (
            (purple.startsWith("#") ? chalk.bold.hex(purple) : chalk.bold.cyan)(
              t.text,
            ) + "\n"
          );
        return linkMarkdown(t.raw)
          .replace(/\*\*(.+?)\*\*/g, (_, x) => chalk.bold(x))
          .replace(/\x60([^\x60]+)\x60/g, (_, x) => chalk.cyan(x));
      })
      .join("")
      .trim();
  } catch {
    return safe(s);
  }
}
const allCommands = { ...commands, ...settingsCommands };
const help =
  "Drag to copy · Ctrl+Y copy answer · /copy for more · PgUp/PgDn scroll\nShift+Tab mode · Ctrl+T details · Ctrl+E editor · Esc stop\n" +
  Object.entries(allCommands)
    .map(([k, v]) => ("/" + k).padEnd(14) + v)
    .join("\n") +
  "\n\nUse /workflow new to create a slash command. Run /workflow TASK to execute plan → code → review.\nRun /settings for mode, auth, improve, rules, mcp, skills & git tools.";
const info = (t) =>
  (({
    claude: "Claude Code",
    free: "Custom Gateway",
    codex: "Codex",
    agy: "Antigravity",
    gemini: "Gemini",
  })[t.a] || t.a) +
  "  /  " +
  (t.model || "default") +
  effortLabel(t.effort);
function historyOf(chat) {
  return (
    chat.inputs ||
    chat.turns
      .filter((t) => !["review", "improve"].includes(t.role))
      .map((t) => t.q)
      .slice(-100)
  );
}
import {toolNames,toolItems} from "../core/commands.mjs";
import {desktopBridge,openTerminal,localWorkspaces,revealChatFolder} from "./desktop.mjs";
function App({desktop}) {
  const app = useApp();
  function startNative(request) {
    if (!desktop) {
      pending=request;
      return app.exit();
    }
    Promise.resolve().then(()=>openTerminal(request)).then(
      ()=>add("Native CLI","Continue in your terminal. Use /doctor here to check sign-in."),
      error=>add("Terminal",safe(error.message))
    );
  }

  const [dialog, openDialog] = useState(null);
  const [voiceStatus, voiceState] = useState("");
  const [voiceFrame, frame] = useState(null);
  const recording = React.useRef(null);
  const pasteUnits = React.useRef([]);
  function restoreInput(input) {
    const block = pasteBlock(input);
    pasteUnits.current = block ? [block] : Array.from(input);
    set(display(pasteUnits.current));
  }
  useEffect(
    () => () => {
      recording.current?.cancel();
      recording.current = null;
    },
    [],
  );
  useEffect(() => {
    if (dialog && recording.current) recording.current.cancel();
  }, [dialog]);
  async function toggleRecording() {
    if (recording.current) return recording.current.finish();
    let active;
    try {
      frame({ levels: [], partial: "", started: Date.now() });
      voiceState("Preparing microphone");
      active = dictate(
        voiceState,
        undefined,
        db.voiceEngine,
        ({ level, partial, language }) => {
          if (recording.current !== active) return;
          frame((f) => ({
            ...f,
            language: language ?? f.language,
            partial: partial ?? f.partial,
            levels:
              level === undefined ? f.levels : [...f.levels.slice(-33), level],
          }));
        },
        db.voiceLanguage,
      );
      recording.current = active;
      const transcript = await active.result;
      if (transcript && recording.current === active) {
        set((previous) => {
          const next = appendTranscript(previous, transcript);
          if (display(pasteUnits.current) === previous)
            pasteUnits.current = pasteUnits.current.concat(Array.from(next.slice(previous.length)));
          return next;
        });
        selectCommand(0);
      }
    } catch (e) {
      add("Dictation", safe(e.message));
    } finally {
      if (recording.current === active || !active) {
        recording.current = null;
        voiceState("");
      }
    }
  }
  const [, redraw] = useState(0);
  const [size, setSize] = useState(() => ({
    rows: process.stdout.rows || 24,
    cols: process.stdout.columns || 80,
  }));
  const [scrollOffset, setScrollOffset] = useState(0);
  useEffect(() => {
    const id = setInterval(() => redraw((n) => n + 1), 60000);
    return () => clearInterval(id);
  }, []);
  useEffect(() => {
    const onResize = () =>
      setSize({
        rows: process.stdout.rows || 24,
        cols: process.stdout.columns || 80,
      });
    process.stdout.on("resize", onResize);
    return () => process.stdout.off("resize", onResize);
  }, []);
  const [agent, setAgent] = useState(
      activated ||
        (installed.includes(db.lastAgent) && db.lastAgent !== "free"
          ? db.lastAgent
          : null) ||
        (installed.includes(session.agent) && session.agent !== "free"
          ? session.agent
          : installed[0] || "codex"),
    ),
    [draft, set] = useState(""),
    [attachedFiles, queue] = useState([]),
    [menu, show] = useState(null),
    [idx, index] = useState(0),
    [busy, work] = useState(""),
    [expanded, setExpanded] = useState(false),
    [live, stream] = useState(""),
    [liveSteps, setLiveSteps] = useState([]),
    [startedAt, setStartedAt] = useState(0),
    [tick, time] = useState(0),
    [auto, setAuto] = useState(db.audioRouting === true),
    [selectedAccess, setAccess] = useState(() => savedAccess(db, agent));
  function safeSave() {
    try {
      save();
    } catch (e) {
      add("State", e.message);
    }
  }
  onPermissionError = (e) => add("Permissions", e.message);
  function rememberChoice(a, options) {
    db.lastAgent = a;
    try {
      savePreferences(a, options);
    } catch (e) {
      add("Preferences not saved", e.message);
    }
  }
  function changeMode(mode) {
    if (mode !== "full") {
      db.permissionMode = mode;
      rememberChoice(agent, { mode });
    }
    setAccess(mode);
  }
  function restoreMode(nextAgent = agent) {
    const mode = savedAccess(db, nextAgent);
    if (db.permissionMode === "auto" && mode !== "auto")
      add("Mode", nextAgent + " has no Auto mode. Using Manual here.");
    setAccess(mode);
  }
  const files = attachedFiles;
  const [sentHistory, remember] = useState(() => historyOf(session));
  const [promptQueue, setPromptQueue] = useState([]);
  const promptQueueRef = React.useRef([]);
  const [background] = useState(() => new BackgroundTasks());
  const [paused, pause] = useState(false);
  useEffect(() => () => background.stopAll(), [background]);
  function updateQueue(items) {
    promptQueueRef.current = items;
    setPromptQueue(items);
    if (!items.length) pause(false);
  }
  useEffect(() => {
    if (
      busy ||
      controller ||
      menu ||
      dialog ||
      paused ||
      voiceStatus ||
      !promptQueue.length ||
      promptQueueRef.current !== promptQueue
    )
      return;
    const [next, ...rest] = promptQueue;
    updateQueue(rest);
    void submitRef.current(next, true, true);
  }, [busy, menu, dialog, paused, promptQueue, voiceStatus]);
  function stopTurn(advance = false, owner = controller) {
    if (owner !== controller) return;
    if (advance && !promptQueueRef.current.length)
      return add("Queue", "No queued prompts.");
    if (!owner) {
      if (advance) pause(false);
      else add("Tasks", "No agent running.");
      return;
    }
    if (owner.signal.aborted) return;
    owner.advance = advance;
    owner.abort();
  }
  function queueMenu() {
    const items = promptQueueRef.current;
    if (!items.length) return add("Queue", "No queued prompts.");
    pick(
      "Queued prompts",
      [...items.map((v, i) => i + 1 + ". " + v), "Clear all queued"],
      (_, i) => {
        if (items !== promptQueueRef.current) return;
        if (i === items.length) return updateQueue([]);
        const remaining = items.filter((_, n) => n !== i);
        pick(
          safe(items[i]).replace(/\s+/g, " ").slice(0, 60),
          [
            "Remove from queue",
            controller ? "Stop current & run this next" : "Run now",
          ],
          (_, choice) => {
            if (items !== promptQueueRef.current) return;
            if (!choice) return updateQueue(remaining);
            updateQueue([items[i], ...remaining]);
            stopTurn(true);
          },
        );
      },
    );
  }
  function taskMenu() {
    const owner = controller;
    const choices = [];
    const count = promptQueueRef.current.length;
    if (count) choices.push(["Manage queue (" + count + ")", queueMenu]);
    if (owner) {
      if (count)
        choices.push([
          "Stop current & start next",
          () => stopTurn(true, owner),
        ]);
      choices.push([
        "Stop agent" + (count ? " & pause queue" : "") + " · " + owner.task,
        () => stopTurn(false, owner),
      ]);
    } else if (count) choices.push(["Resume queue", () => pause(false)]);
    for (const job of background.jobs.values()) {
      choices.push([
        "Stop #" +
          job.id +
          " · " +
          job.label +
          " · " +
          Math.floor((Date.now() - job.started) / 1000) +
          "s",
        () => {
          if (background.jobs.has(job.id)) {
            job.stop();
            add("Stopped", job.label);
          }
        },
      ]);
    }
    if (!choices.length)
      return add("Tasks", "No running tasks or queued prompts.");
    const current = liveSteps.at(-1);
    const status = owner
      ? [busy, current?.title, current?.detail].filter(Boolean).join(" · ")
      : "Background tasks";
    pick(
      "Tasks · " +
        safe(status)
          .replace(/\s+/g, " ")
          .slice(0, Math.max(12, size.cols - 14)),
      choices.map(([label]) => label.replace(/\s+/g, " ")),
      (_, i) => choices[i][1](),
    );
  }
  const submitRef = React.useRef();
  submitRef.current = submit;
  const [showFiles, toggleFiles] = useState(Boolean(db.showFiles));
  useEffect(() => {
    if (Boolean(db.showFiles) !== showFiles) {
      db.showFiles = showFiles;
      safeSave();
    }
  }, [showFiles]);
  const [fileIdx, setFileIdx] = useState(0);
  const [touchedFiles, setTouchedFiles] = useState(() => sessionFiles(session));
  function refreshTouched(reset = false) {
    const next = sessionFiles(session);
    setTouchedFiles(next);
    setFileIdx((i) => reset ? 0 : Math.min(i, Math.max(0, next.length - 1)));
  }
  function switchChat(chat = { turns: [], notes: "" }) {
    enterWorkspace?.(chat);
    session = chat;
    refreshTouched(true);
    setScrollOffset(0);
  }
  const trusted = React.useRef("");
  const [screen, resetScreen] = useState(0);
  const [log, write] = useState([
    {
      id: 0,
      title: "Tria",
      body: handoffError || (session.turns.length
        ? "Resumed · " + session.turns[0].q.slice(0, 48)
        : installed.length
          ? "Type / for commands & skills    Shift+↑↓ history    Shift+Tab mode"
          : "Use /auth to set up your first agent."),
    },
  ]);
  const loadedSkills = useMemo(() => {
    try {
      return skills();
    } catch {
      return new Map();
    }
  }, []);
  const specialists = resolveAgents(library, db, agent, loadedSkills);
  const flowNames = Object.keys(db.flows);
  const skillNames = useMemo(() => [...loadedSkills.keys()], [loadedSkills]);
  const add = (
    title,
    body,
    rich = false,
    steps = undefined,
    summary = "",
    attachments = [],
  ) => {
    if(desktop && ["Model","Mode","Fresh chat"].includes(title)){redraw(n=>n+1);return}
    if(desktop && ["Model discovery","Effort","Claude Code","Unavailable","Editor","Fonts","Dictation","Whisper","Settings saved","Permissions","Native CLI","Terminal"].includes(title))return desktop.notice(body);
    write((l) => [
      ...l,
      { id: ++seq, title, body, rich, steps, summary, attachments },
    ]);
    setScrollOffset(0);
  };
  const pick = (title, items, choose, active) => {
    index(0);
    show({ title, items, choose, active });
  };
  const dialogs = React.useRef([]);
  function ask(spec) {
    const queue = dialogs.current;
    return new Promise((resolve, reject) => {
      const owner = controller;
      const signal = owner?.signal;
      const abort = () => finish(null);
      function finish(value) {
        signal?.removeEventListener("abort", abort);
        const position = queue.findIndex((entry) => entry.finish === finish);
        if (position < 0) return;
        queue.splice(position, 1);
        if (!position) openDialog(queue[0] ?? null);
        if (value === null) {
          reject(Error("Cancelled. No further steps will run."));
          if (spec.abortOnCancel !== false) owner?.abort();
        } else resolve(value);
      }
      queue.push({ ...spec, key: ++seq, finish });
      if (signal?.aborted) return finish(null);
      signal?.addEventListener("abort", abort, { once: true });
      if (queue.length === 1) openDialog(queue[0]);
    });
  }
  // Show local counts immediately. A late quota response must never replace another dialog.
  useEffect(() => {
    if (!dialog?.quota) return;
    const { key, quota } = dialog;
    const request = new AbortController();
    const showQuota = (text) => {
      if (request.signal.aborted) return;
      openDialog(current => current?.key === key
        ? { ...current, details: safe(text) + "\n\n" + current.localReport }
        : current);
    };
    if (installed.includes(quota)) {
      limits(quota, request.signal, size.cols - 6).then(showQuota, () =>
        showQuota("Quota unavailable · Check /doctor or /auth " + quota));
    } else showQuota("Provider unavailable · Check /doctor");
    return () => request.abort();
  }, [dialog?.key]);
  const switchTo = (a) => {
    if (a === "free") {
      if (!gatewayConfigured())
        return add(
          "Claude Code",
          "No gateway detected. Select /claude to use your normal Claude Code configuration.",
        );
    }
    db.audioRouting = false;
    rememberChoice(a, { routing: true });
    restoreMode(a);
    setAgent(a);
    setAuto(false);
  };
  const currentEffort = savedEffort(db, agent, db.choices[agent]);
  const chooseModel = async (m, requested = "", explicit = false) => {
    const model = m === "default" ? "" : m;
    let effort;
    try {
      effort = await selectEffort(
        agent,
        model,
        ask,
        savedEffort(db, agent, model),
        requested,
        explicit,
      );
    } catch (e) {
      if (!e.message.startsWith("Cancelled")) add("Effort", e.message);
      return;
    }
    db.efforts ??= {};
    db.efforts[effortKey(agent, model)] = effort;
    db.choices[agent] = m === "default" ? "" : m;
    if (db.choices[agent])
      db.recent[agent] = [...new Set([m, ...(db.recent[agent] || [])])].slice(
        0,
        10,
      );
    if (!explicit) db.audioRouting = false;
    rememberChoice(agent, { model, routing: !explicit });
    if (!explicit) setAuto(false);
    add("Model", agent + " / " + (model || "default") + effortLabel(effort));
  };
  useEffect(() => {
    if (busy && !desktop) {
      const h = setInterval(() => time((v) => v + 1), 100);
      return () => clearInterval(h);
    }
  }, [busy]);
  function enqueue(item) {
    if (files.length >= 4) {
      discard([item]);
      return add(
        "Attachments",
        "Four files per turn. Clear files to start over.",
      );
    }
    queue([...files, item]);
  }
  useEffect(() => {
    const inbox = process.env.TRIA_INBOX;
    if (!inbox || busy) return;
    const timer = setInterval(() => {
      try {
        const f = fs
          .readdirSync(inbox)
          .find((x) => /^paste-[a-f0-9-]+\.png$/.test(x));
        if (!f) return;
        const dest = path.join(
          inbox,
          "image-" + crypto.randomUUID().slice(0, 8) + ".png",
        );
        fs.renameSync(path.join(inbox, f), dest);
        enqueue(receive(dest));
      } catch (e) {
        add("Paste", e.message);
      }
    }, 300);
    return () => clearInterval(timer);
  }, [busy, files]);
  const { settings, docs, servers } = createMenus({
    ask,
    agent,
    pick,
    add,
    work,
    set,
    save: safeSave,
    db,
  });
  const shortcuts = primary;
  const matchesFor = (line) =>
    line === "/"
      ? shortcuts
      : slashMatches(line, allCommands, [...flowNames, ...skillNames, ...Object.keys(specialists)]);
  function actions() {
    const names = shortcuts;
    pick(
      "COMMANDS",
      names.map(
        (k) => ("/" + k).padEnd(15) + (commands[k] || "Saved workflow"),
      ),
      (_, i) => void submitRef.current("/" + names[i], true),
    );
  }
  function removeFile(i) {
    if (!files[i]) return;
    const rest = files.filter((_, n) => n !== i);
    if (!rest.some((item) => item.f === files[i].f)) discard([files[i]]);
    queue(rest);
  }
  function pasteText() {
    if (process.platform !== "darwin") return desktopText();
    try {
      return execFileSync("/usr/bin/pbpaste", {
        encoding: "utf8",
        timeout: 3000,
      });
    } catch {
      return "";
    }
  }
  function pasteImage(allowText = false) {
    try {
      const item = paste(allowText);
      if (typeof item === "string") return item;
      enqueue(item);
    } catch (e) {
      add(
        "Clipboard",
        e.message.includes("Copy an image first")
          ? "Copy an image or choose a file with Ctrl+A."
          : e.message,
      );
    }
    return "";
  }
  function voiceMenu(arg = "") {
    const {choices,selected}=voiceOptions(db);
    const available=choice=>choice.available;
    const apply = (choice) => {
      if (!choice)
        return add("Dictation", "Choose "+choices.map(c=>"/voice "+c.id).join(" or "));
      if (!available(choice))
        return add(
          "Whisper",
          choice.id === "am"
            ? "Place an Amharic Whisper model at ~/.tria-cli/voice/ggml-amharic.bin and install whisper-cli. See README for setup."
            : "Install whisper-cli and set TRIA_WHISPER_MODEL to the absolute model path.",
        );
      db.voiceEngine = choice.engine;
      db.voiceLanguage = choice.engine === "apple" ? undefined : choice.id;
      safeSave();
      add("Dictation", choice.label + " · Ctrl+R to record");
    };
    if (arg)
      return apply(choices.find((choice) => choice.id === arg.toLowerCase()));
    pick(
      "Dictation · engine and language",
      choices.map(
        (choice) =>
          (choice.id === selected ? "● " : "  ") +
          choice.label +
          (available(choice) ? "" : " · setup required"),
      ),
      (_, i) => apply(choices[i]),
    );
  }
  function attachments() {
    const choices = [
      ["Choose image or audio from files…", pickFile],
      ["Transcribe microphone · Ctrl+R", toggleRecording],
      ["Dictation language and engine…", () => voiceMenu()],
      ["Paste image from clipboard", () => pasteImage()],
      ...files.map(({ f }, i) => [
        "Remove " + (i + 1) + " · " + path.basename(f),
        () => removeFile(i),
      ]),
    ];
    pick(
      "Attachments",
      choices.map(([name]) => name),
      (_, i) => choices[i][1](),
    );
  }
  const [wheelMode, setWheelMode] = useState(true);
  const drag = React.useRef(null);
  const [highlight, highlightText] = useState(null);
  function clearSelection() {
    drag.current = null;
    highlightText(null);
  }
  function toggleMouse(enabled) {
    clearSelection();
    setWheelMode(enabled);
    process.stdout.write(mouseMode(enabled));
  }
  async function pickFile() {
    if (process.platform !== "darwin") {
      try {
        let picked;
        try {picked=desktopFile()} catch {}
        if(picked==="")return;
        const file = picked ?? await ask({
          title: "Image or audio file path",
          free: true,
        });
        enqueue(attach(file));
      } catch (e) {
        if (!e.message.startsWith("Cancelled")) add("Attachment", e.message);
      }
      return;
    }
    try {
      enqueue(
        attach(
          execFileSync(
            "/usr/bin/osascript",
            [
              "-e",
              'POSIX path of (choose file with prompt "Choose an image or audio file")',
            ],
            { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] },
          ).trim(),
        ),
      );
    } catch (e) {
      if (!e.status) add("Attachment", e.message);
    }
  }
  function copy(kind) {
    try {
      const latest = log.findLast((item) => item.title === "You")?.body;
      copyToClipboard(copyText(session, kind, latest));
      add(
        "Copied",
        kind === "all"
          ? "Chat copied to clipboard."
          : "Last " + kind + " copied to clipboard.",
      );
    } catch (e) {
      add("Clipboard", e.message);
    }
  }
  // Keep one listener attached across prompt swaps and spinner redraws.
  function scrollChat(delta) {
    setScrollOffset((o) =>
      Math.max(0, Math.min(maxScroll, Math.min(o, maxScroll) + delta)),
    );
  }
  const dialogInput = React.useRef(null);
  const keyboard = React.useRef(null);
  const exitTimer = React.useRef(null);
  const [exitPending, setExitPending] = useState(false);
  useEffect(() => () => clearTimeout(exitTimer.current), []);
  useInput(React.useCallback((s, k) => keyboard.current?.(s, k), []), {isActive:!desktop});
  React.useLayoutEffect(() => {
    keyboard.current = (s, k) => {
      const interrupt = k.ctrl && s === "c";
      if (!interrupt && exitTimer.current) {
        clearTimeout(exitTimer.current);
        exitTimer.current = null;
        setExitPending(false);
      }
      const pointer = /^\x1b?\[<(0|32);(\d+);(\d+)([Mm])$/.exec(s);
      if (pointer) {
        const col = Number(pointer[2])-1, row = Number(pointer[3])-1;
        const release = pointer[4] === "m";
        if (!release && pointer[1] === "0") {
          clearSelection();
          if (row === size.rows-1) return setScrollOffset(0);
          if (showFiles && col >= size.cols-paneWidth) {
            if (row >= 1 && row <= Math.min(touchedFiles.length, Math.max(3, Math.floor(viewRows / 3)))) {
              setFileIdx(row - 1);
              const file = touchedFiles[row - 1].path;
              if (existingFile(file)) void openEditor(file).catch(e=>add("Editor",advice(e)));
              else add("Editor", "This session recorded " + file + ", but it is no longer on disk.");
            }
            return;
          }
          if (!welcome && row>=0 && row<visibleLines.length)
            drag.current = {anchor:{row,col}, lines:visibleLines};
          return;
        }
        if (!drag.current) return;
        const {anchor,lines} = drag.current;
        const end = {row:Math.max(0,Math.min(row,lines.length-1)),col:Math.max(0,col)};
        if (release) drag.current = null;
        if (anchor.row===end.row && anchor.col===end.col) {
          highlightText(null);
          const target = release && clickedFile(lines[row] || "",col);
          if (target) void openEditor(target).catch(e=>add("Editor",advice(e)));
          return;
        }
        const selected = selectionRows(lines,anchor,end);
        highlightText({...selected,lines});
        if (release && selected.text.trim()) {
          try { copyToClipboard(selected.text); }
          catch { add("Clipboard","Copy failed. Use /mouse select for native selection."); }
        }
        return;
      }
      if (highlight || drag.current) {
        clearSelection();
        if (k.escape || (k.ctrl && ["c","y"].includes(s))) return;
      }
      if (k.ctrl && s === "y" && !dialog) {
        copy("answer");
        return;
      }
      if (interrupt) {
        if (!exitTimer.current) {
          setExitPending(true);
          exitTimer.current = setTimeout(() => {
            exitTimer.current = null;
            setExitPending(false);
          }, 2000);
          return;
        }
        clearTimeout(exitTimer.current);
        recording.current?.cancel();
        background.stopAll();
        controller?.abort();
        app.exit();
        return;
      }

      const wheel = s.match(/^\x1b?\[<(64|65);\d+;\d+M$/);
      if (wheel) {
        scrollChat(wheel[1] === "64" ? 3 : -3);
        return;
      }
      if (
        s === "\x1b[F" ||
        s === "\x1b[4~" ||
        s === "\x1b[1;5F" ||
        k.end
      ) {
        setScrollOffset(0);
        return;
      }
      if (
        k.ctrl &&
        s === "x" &&
        controller &&
        promptQueueRef.current.length &&
        !menu
      )
        return stopTurn(true);
      const modal = dialogs.current.length || dialog;
      // Terminals can translate wheel events into plain arrow keys.
      if (!modal && !menu && !suggestions.length && !k.ctrl && !k.shift &&
          !k.meta && (k.upArrow || k.downArrow)) {
        scrollChat(k.upArrow ? 1 : -1);
        return;
      }
      const chatPage = modal && k.ctrl && (s === "p" || s === "n");
      if (chatPage || ((k.pageUp || k.pageDown) && !modal)) {
        scrollChat(
          (k.pageUp || s === "p" ? 1 : -1) * Math.max(1, viewRows - 1),
        );
        return;
      }
      if (modal) {
        if (dialog && dialog.key === dialogs.current[0]?.key)
          dialogInput.current?.(s, k);
        return;
      }
      if (!menu && k.ctrl && s === "r") return void toggleRecording();
      if (recording.current) {
        if (k.escape) recording.current.cancel();
        if (k.return) recording.current.finish();
        return;
      }
      if (k.ctrl && s === "t") {
        setExpanded((v) => !v);
        setScrollOffset(0);
        return;
      }
      if (menu) {
        if (k.escape) {
          menu.cancel?.();
          show(null);
        }
        if (k.upArrow || k.downArrow)
          index(
            (idx + (k.upArrow ? -1 : 1) + menu.items.length) %
              menu.items.length,
          );
        if (k.return) {
          show(null);
          menu.choose(menu.items[idx], idx);
        }
        return;
      }
      if (!k.shift && suggestions.length && (k.upArrow || k.downArrow)) {
        selectCommand((i) =>
          moveSelection(i, k.upArrow ? -1 : 1, suggestions.length),
        );
        return;
      }
      if (k.ctrl && s === "k") return taskMenu();
      if (busy || controller) {
        if (k.escape) stopTurn();
        if (k.tab) actions();
        return;
      }
      if (k.ctrl && s === "a") return attachments();
      if (k.backspace && !draft && files.length)
        return removeFile(files.length - 1);
      if ((k.ctrl && s.toLowerCase() === "v") || s === "\x16") {
        pasteImage();
        return;
      }
      if (k.ctrl && s === "e") {
        const last = [...log]
          .reverse()
          .flatMap((l) => [...(l.steps || [])].reverse())
          .find((s) => ["File changed", "Reading file"].includes(s.title));
        void openEditor(
          showFiles
            ? touchedFiles[fileIdx]?.path
            : files.at(-1)?.f || last?.detail,
        ).catch((e) => add("Editor", advice(e)));
        return;
      }
      if ((k.ctrl && (s === "o" || s === "O")) || s === "\x0f") {
        toggleFiles((open) => !open);
        return;
      }
      if (showFiles && !menu && !suggestions.length && !draft) {
        if (k.ctrl && (k.upArrow || k.downArrow) && touchedFiles.length) {
          setFileIdx((i) =>
            moveSelection(i, k.upArrow ? -1 : 1, touchedFiles.length),
          );
          return;
        }
      }
      if ((k.tab && k.shift) || s === "\x1b[Z" || s === "\x1b[9;2u") {
        changeMode(cycle(agent, selectedAccess));
        return;
      }
      if (k.tab) return actions();
      if (k.ctrl && s === "g") chooseAgent();
      if (k.ctrl && s === "p") void submit("/model", true);
    };
  });
  function chooseAgent() {
    pick(
      "Select coding CLI",
      agents.map(
        (a) =>
          (a === "free" ? "Custom Gateway · experimental" : a) +
          (installed.includes(a) ? "" : "  ·  missing"),
      ),
      (_, i) => switchTo(agents[i]),
      agents.indexOf(agent),
    );
  }
  async function submit(raw, keep = false, queued = false, resumeIndex, revertPath) {
    const access = queuedAccess(selectedAccess, queued);
    const input = raw.trim();
    const files = queued ? [] : attachedFiles;
    if ((menu && !keep) || dialog) return;
    if (!input || input === "/") {
      set("");
      return actions();
    }
    const cmd = input.split(/\s/)[0],
      arg = input.slice(cmd.length).trim();
    const route = commandRoute(cmd, arg);
    if ((busy || controller) && route === "turn") {
      updateQueue([...promptQueueRef.current, input]);
      if (!keep) set("");
      return;
    }
    if (!keep) set("");
    if (route === "background")
      return background.run(
        cmd,
        async (signal) => {
          const run = (name, args) => exec(name, args, false, signal);
          if (cmd === "/doctor") return ["Doctor", await doctor(signal)];
          if (cmd === "/mcp")
            return [
              "MCP",
              arg === "list"
                ? await mcp(agent, mcpArgs(agent, "list"), signal)
                : await testMcp(arg.slice(5).trim(), signal),
            ];
          if (cmd === "/rtk")
            return [
              "RTK",
              rtk
                ? await run("rtk", ["gain"])
                : process.platform==="darwin"?"Run tria --rtk in your shell.":"Optional RTK is not installed.",
            ];
          if (cmd === "/usage")
            return ["Usage", usageReport(session, db.sessions, db.tokenBudget, db.leanAgy, size.cols - 6)];
          const { blocked } = policy();
          const names = (
            await run("git", [
              "diff",
              "--relative",
              "--no-ext-diff",
              "--name-only",
              "-z",
              "HEAD",
            ])
          )
            .split("\0")
            .filter((n) => n && !blocked(n));
          signal.throwIfAborted();
          return [
            "Tracked changes",
            names.length
              ? await run("git", [
                  "--literal-pathspecs",
                  "diff",
                  "--relative",
                  "--no-ext-diff",
                  "--no-renames",
                  "HEAD",
                  "--",
                  ...names,
                ])
              : "No visible changes.",
          ];
        },
        (title, text) =>
          cmd === "/usage"
            ? void ask({
                title: arg === "local" ? "Usage · Local" : "Usage · " + agent + " · Account quota · local time",
                usage: true,
                localReport: safe(text),
                quota: arg === "local" ? null : agent,
                details: (arg === "local" ? "" : "Checking limits…\n\n") + safe(text),
                items: ["Close"],
                abortOnCancel: false,
              }).catch(() => {})
            : add(title, safe(text)),
        () => redraw((n) => n + 1),
      );
    let finishChanges;
    let stageEvents = [];
    let startedTask = false;
    try {
      if (cmd === "/voice") return voiceMenu(arg);
      if (cmd === "/transcribe") return void toggleRecording();
      if(cmd==="/budget"){
        const value=arg || await ask({title:"Session warning budget · input + output",details:"Enter a token count or off. Warns at 80% and before subsequent requests. Cannot stop a running provider. Current setting · "+(db.tokenBudget||"off"),free:true});
        if(value!=="off" && (!/^\d+$/.test(value)||Number(value)<1||!Number.isSafeInteger(Number(value))))throw Error("Use /budget 100000 or /budget off.");
        db.tokenBudget=value==="off"?0:Number(value);
        safeSave();
        return add("Session budget",db.tokenBudget?db.tokenBudget.toLocaleString()+" tokens per session · warnings at 80% and 100%":"Off");
      }
      if(cmd==="/agy-context"){
        const pick=await ask({title:"Antigravity · "+(db.leanAgy?"Minimal":"Native"),details:"Minimal asks agy ACP to disable default customizations. It cannot remove all provider instructions, tool context or project rules. Change starts a fresh agy thread. /clear also clears Tria chat history.",items:["Keep current","Minimal · disable defaults","Native · use agy defaults"]});
        if(!pick)return;
        if(Boolean(db.leanAgy)!==(pick===1)) {
          setAgyContext(db,session,pick===1);
          safeSave();
        }
        return add("Antigravity",db.leanAgy?"Minimal · default customizations disabled for ACP":"Native defaults");
      }
      if (cmd === "/tasks") return taskMenu();
      if (cmd === "/queue") return queueMenu();
      if (cmd === "/next" || cmd === "/stop") return stopTurn(cmd === "/next");
      if (cmd === "/permissions") {
        const { session: sessRules, always } = permissionGuard.list();
        const rows = [
          ...sessRules.map((k) => ({ scope: "session", key: k, label: "[session] " + k })),
          ...always.map((k) => ({ scope: "always", key: k, label: "[always]  " + k })),
        ];
        if (!rows.length)
          return add("Permissions", "No saved session or persistent approvals.");
        return pick(
          "Saved approvals · select to revoke",
          [...rows.map((r) => r.label), "Revoke all"],
          (_, i) => {
            if (i === rows.length) {
              permissionGuard.clearAll();
              return add("Permissions", "Revoked all saved approvals.");
            }
            permissionGuard.revoke(rows[i].scope, rows[i].key);
            add("Permissions", "Revoked: " + rows[i].key);
          },
        );
      }
      if (cmd === "/handoff") {
        const block = formatRecord(session.record, session.notes);
        const turns = (session.turns || [])
          .filter((t) => !["improve", "plan"].includes(t.role))
          .slice(-4).length;
        return add(
          "Handoff context → " + agent,
          (block || "No project record yet. Send a message first.") +
            `\n\nRecent turns included: ${turns}` +
            (files.length ? `\nAttachments: ${files.map((f) => path.basename(f.f)).join(", ")}` : ""),
        );
      }
      if (cmd === "/copy") {
        if (arg) return copy(arg);
        return pick(
          "Copy to clipboard",
          ["Last answer", "Last question", "Entire chat"],
          (_, i) => copy(["answer", "question", "all"][i]),
        );
      }
      if (cmd === "/mouse") {
        if(desktop)return add("Mouse","Drag to select text. Scroll with the wheel or trackpad.");
        if (arg && !["scroll", "select"].includes(arg))
          return add("Mouse", "Use /mouse scroll or /mouse select.");
        const enabled = arg !== "select";
        toggleMouse(enabled);
        return add(
          "Mouse",
          enabled
            ? "Drag to highlight and copy. Scroll with the wheel."
            : "Native terminal selection enabled. Use /mouse to restore Tria selection and wheel scrolling.",
        );
      }
      if (cmd === "/update") {
        work("Checking release");
        return add("Update", await updateInstall(arg, ask));
      }
      if (cmd === "/editor") {
        const choices=detectEditors();
        const apply = (name) => {
          if (!choices.includes(name)) return add("Editor", choices.join(", "));
          if (name === "auto") {
            delete db.editor;
            delete process.env.TRIA_IDE;
          } else process.env.TRIA_IDE = db.editor = name;
          safeSave();
          add("Editor", name + " · Ctrl+E opens the selected file");
        };
        return arg ? apply(arg) : pick("Open files with", choices, apply);
      }
      if (cmd === "/open") {
        if (!arg) return set("/open ");
        await openEditor(arg);
        return;
      }
      if (cmd === "/changes") {
        const groups = session.changes || [];
        return add(
          "Session changes",
          groups.length
            ? groups
                .map(
                  (g) =>
                    new Date(g.at).toLocaleString() +
                    "  " +
                    g.task +
                    "\n" +
                    g.files.join("\n"),
                )
                .join("\n\n")
            : "No recorded changes.",
        );
      }
      if (cmd === "/undo") {
        if (access === "plan")
          throw Error("Leave Plan mode before restoring files.");
        const message = await undo(session, ask, revertPath);
        refreshTouched();
        return add("Undo", message);
      }
      if (cmd === "/rename") {
        if (!session.turns.length)
          return add("History", "Send a message before naming this chat.");
        if (!arg) return set("/rename ");
        session.name = arg.slice(0, 100);
        safeSave();
        return add("Chat renamed", session.name);
      }
      if (cmd === "/export") {
        if (access === "plan") throw Error("Leave Plan mode before exporting.");
        const file = arg || "tria-chat-" + Date.now() + ".md";
        if (inspect(file) !== null)
          throw Error("Export destination already exists.");
        fs.mkdirSync(path.dirname(file), { recursive: true });
        fs.writeFileSync(
          file,
          "# " +
            (session.name || "Tria chat") +
            "\n\n" +
            session.turns
              .map(
                (t) =>
                  "## You\n\n" + t.q + "\n\n## " + info(t) + "\n\n" + t.text,
              )
              .join("\n\n"),
          { flag: "wx", mode: 0o600 },
        );
        return add("Exported", path.resolve(file));
      }
      if (cmd === "/delete") {
        if (
          (await ask({
            title: "Delete this local chat? Native threads remain.",
            items: ["Cancel", "Delete chat"],
          })) !== 1
        )
          return;
        db.sessions = db.sessions.filter((s) => s !== session);
        safeSave();
        switchChat();
        remember([]);
        write([]);
        trusted.current = "";
        restoreMode();
        discard(files);
        queue([]);
        return add("Deleted", "Started a new chat.");
      }
      if (cmd === "/tools" || cmd === "/settings") {
        return pick("More tools",toolItems,(_,i)=>void submitRef.current("/"+toolNames[i],true));
      }
      if (cmd === "/fonts") {
        const choice = await ask({
          title: "Ethiopic font setup",
          details: "Install Noto Serif Ethiopic for your user account. If VS Code is installed, add Nyala and Noto Serif Ethiopic to its terminal font fallbacks across all projects.",
          items: ["Cancel", "Install font and configure VS Code"],
          abortOnCancel: false,
        }).catch(() => 0);
        if (choice !== 1) return;
        const { installFonts } = await import("../../src/fonts/install.mjs");
        const updated = installFonts();
        return add("Fonts", "Noto Serif Ethiopic is installed." +
          (updated ? " VS Code terminal settings updated." : "") +
          " Reopen your terminal to apply.");
      }
      if (cmd === "/mode") {
        const names = supported(agent);
        const apply = (m) => {
          if (!names.includes(m))
            return add("Unavailable", agent + " supports " + names.join(", "));
          if (m === "full")
            return pick(
              "Bypass native approvals for the next task, including its coding stage?",
              ["Cancel", "Enable full access once"],
              (_, i) => {
                if (i) changeMode(m);
              },
            );
          changeMode(m);
          add("Mode", modes[m]);
        };
        if (arg) return apply(arg);
        return pick(
          agent + "   /   Permissions",
          names.map((k) => (k === access ? "● " : "  ") + modes[k]),
          (_, i) => apply(names[i]),
          names.indexOf(access),
        );
      }
      if (cmd === "/native") {
        if(agent==="agy"&&db.leanAgy)return add("Antigravity","Minimal ACP sessions cannot be resumed with native defaults. Use /agy-context for future requests.");
        if (!["gemini", "agy"].includes(agent))
          return add(
            "Native questions",
            "Codex and Claude requests appear here automatically.",
          );
        const model = db.choices[agent] || "";
        const id =
          session.native?.[
            nativeKey(agent, model, "chat", access, "", currentEffort)
          ]?.id;
        if (!id)
          return add(
            "Native session",
            "Send a chat message with this model first. No matching thread ID saved.",
          );
        if (access === "full")
          return add(
            "Mode",
            "Select a restricted /mode before opening a native session.",
          );
        if (
          (await ask({
            title: "Open native CLI? Tria approval prompts do not apply there.",
            items: ["Cancel", "Open native CLI"],
          })) !== 1
        )
          return;
        return startNative({
          agent,
          id,
          model,
          flags: [
            ...cliFlags(agent, access === "manual" ? "plan" : access, id),
            ...(currentEffort ? ["--effort", currentEffort] : []),
          ],
        });
      }
      if (cmd === "/sessions")
        return add(
          "This chat",
          Object.entries(session.native || {})
            .map(
              ([key, v]) =>
                JSON.parse(key)
                  .map((x) => x || "default")
                  .join(" / ") +
                "  " +
                v.id,
            )
            .join("\n") || "No native threads yet.",
        );
      if (cmd === "/detach") {
        session.native = {};
        safeSave();
        return add(
          "Detached",
          "Retained chat history. New native threads will start next turn.",
        );
      }
      if (cmd === "/reject") {
        delete session.pendingPlan;
        safeSave();
        return add("Plan discarded", "No implementation started.");
      }
      if (cmd === "/checkpoint" || cmd === "/snapshot") {
        work("Saving Git checkpoint");
        const ref = await checkpoint();
        return add(
          "Tracked files saved",
          ref + "\nTracked files only. Review with git diff " + ref,
        );
      }
      if (cmd === "/tree") return add("Project · 4 levels", tree());
      if (cmd === "/ignore") {
        if (arg) exclude(arg);
        return add(
          "Excluded by Tria · native tools still have their own access",
          policy().patterns.trim() || "Use /ignore private/ or /ignore *.log",
        );
      }
      if (cmd === "/auth" || desktop && ["/agent","/workflow","/agents","/doctor"].includes(cmd)) refreshProviders();
      if (cmd === "/auth") {
        const names = Object.keys(providers);
        const start = async (a) => {
          if (!Object.hasOwn(providers, a))
            return add("Sign in", "Choose codex, claude, agy or gemini.");
          const { label, pkg, guide } = providers[a];
          if (installed.includes(a)) {
            const account=await authState(a);
            if(account.canLogout){
              if(await ask({title:"Log out of "+label+"?",details:"This also signs out the native CLI on this computer.",items:["Cancel","Log out"],abortOnCancel:false})!==1)return;
              const result=await logoutProvider(a);
              return add(label,result.label);
            }
            if(account.status==="managed"||account.status==="in")return add(label,account.label+". Manage credentials in your provider settings.");
            if(account.status==="unknown" && await ask({title:label+" · Status unavailable",details:"Open the native CLI to check your account or sign in?",items:["Cancel","Open native CLI"],abortOnCancel:false})!==1)return;
            return startNative(a);
          }
          if (!pkg)
            return add(
              label + " · install the official CLI",
              guide +
                "\nAfter installing, run /auth " +
                a +
                ". Exit the native CLI after signing in.",
            );
          return pick(
            "Install " + pkg + " from npm for this user?",
            ["Cancel", "Install and start official sign-in"],
            (_, i) => {
              if (i) {
                startNative({install:a});
              }
            },
          );
        };
        if (arg) return await start(arg.toLowerCase());
        const states=await Promise.all(names.map(a=>authState(a)));
        const selected=await ask({
          title:"Provider accounts",
          items:names.map((a,i)=>providers[a].label+" · "+states[i].label+(states[i].canLogout?" · Log out…":states[i].status==="out"?" · Sign in…":"")),
          abortOnCancel:false
        });
        return await start(names[selected]);
      }
      if (cmd === "/exit") return desktop ? desktop.close() : app.exit();
      if (cmd === "/help") return add("Commands", help);
      if (cmd === "/agent" || cmd === "/harness") return chooseAgent();
      if (cmd === "/agents") {
        library.refresh();
        refreshFlows();
        try {
          const draft = await specialistMenu({library, db, agent, skills:loadedSkills, ask, work, add, access, arg, save});
          if (draft) set(draft + " ");
        } catch (error) {
          if (!error.message.startsWith("Cancelled")) throw error;
        }
        return;
      }
      if (cmd.startsWith("/") && agents.includes(cmd.slice(1)))
        return switchTo(cmd.slice(1));
      if (cmd === "/auto") {
        db.audioRouting = !auto;
        rememberChoice(agent, { routing: true });
        setAuto(!auto);
        return add(
          "Audio routing " + (!auto ? "enabled" : "disabled") + " · /mode auto controls permissions",
          "Audio → Google · other turns → selected installed agent. No silent retries.",
        );
      }
      if (cmd === "/roles") return settings();
      if (cmd === "/parallel") {
        const compare = /^@[^ ]+\s+@/.test(arg);
        const batch = compare
          ? parallelProfiles(arg, specialists, loadedSkills, db.agentNotes)
          : await parallelMenu({arg,db,ask,work,available:installed.filter(a=>a!=="free"),specialists,skills:loadedSkills});
        if (!batch) return;
        const {task, team} = batch;
        const picked = batch.picked || Object.keys(team);
        if (picked.length < 2) throw Error("Parallel requires at least two tasks or specialists.");
        const prompt = compare ? arg : task;
        let parallelMode = team && Object.values(team).every(p => !p.write) ? "plan" : access;
        if (parallelMode === "manual") {
          const choice = await ask({
            title: "Parallel · Choose permissions for this run",
            details: "Parallel cannot approve individual edits in Manual mode. Your saved mode will stay Manual.",
            items: [
              "Plan · compare read-only reviews",
              "Accept edits · agents can edit temporary worktrees",
              "Cancel",
            ],
          });
          if (choice !== 0 && choice !== 1) return;
          parallelMode = choice === 0 ? "plan" : "edits";
        }
        const candidates = installed.filter(
          (a) => a !== "free" && supported(a).includes(parallelMode),
        );
        if (!candidates.length) throw Error("No installed agents support " + parallelMode + " for /parallel.");

        if (team) for (const {a,write} of Object.values(team)) {
          if (a === "free" || !installed.includes(a) || !supported(a).includes(write ? parallelMode : "plan"))
            throw Error(a + " unavailable for this Parallel run. Choose another CLI or mode.");
        }
        const start = await ask({
          title: "Parallel · " + parallelMode + " · " + picked.length + " agent" + (picked.length === 1 ? "" : "s"),
          details: task + "\n" + picked.map(a => team ? a + " · " + team[a].a + " / " + (team[a].model || "default") + (team[a].effort ? " · " + team[a].effort : "") + " · " + (team[a].write ? parallelMode : "plan") : a + " / " + (db.choices[a] || "default")).join("\n") +
            "\nStarts from Git HEAD without local edits. Each task uses its own quota. " +
            (parallelMode === "plan" ? "Review only." : compare ? "Choose one patch or discard all." : "Review and apply each patch separately."),
          items: ["Cancel", "Start " + picked.length + (compare ? " comparisons" : " tasks")],
        });
        if (start !== 1) return;
        if(!await checkBudget(session.turns,db.tokenBudget,ask))return;
        const route = picked.some(n => (team?.[n]?.a || n) === "claude") ? claudeRoute() : "";
        if (route && trusted.current !== route) {
          const choice = await ask({
            title:
              "Claude Code · " +
              route +
              "\nSend this project context and attachments through your configured gateway?",
            items: ["Cancel", "Use gateway for this chat"],
          });
          if (choice !== 1) {
            restoreInput(input);
            return;
          }
          trusted.current = route;
        }
        controller = new AbortController();
        controller.permission = parallelMode;
        if (parallelMode === "full") restoreMode();
        startedTask = true;
        setLiveSteps([]);
        setStartedAt(Date.now());
        const request = "/parallel " + prompt;
        add("You", request);
        work("Preparing isolated Git worktrees…");
        const result = await runParallel({
          team,leanAgy:db.leanAgy,
          permissionGuard,
          access: parallelMode,
          task,
          agents: picked,
          models: db.choices,
          signal: controller.signal,
          ask,
          onStatus(st) {
            work(
              Object.entries(st)
                .map(([a, s]) => `${a}: ${s}`)
                .join(" · "),
            );
          },
        });
        for (const item of result.ok) {
          add(
            "PARALLEL · " + item.a + (item.files.length ? ` (${item.files.length} files)` : ""),
            (item.diff ? "Temporary worktree · Choose Apply to bring these changes into your project.\n\n" : "") +
            item.res.text + (item.diff ? "\n\n```diff\n" + item.diff.slice(0, 4000) + "\n```" : ""),
            true,undefined,tokenLine(tokens(item.res.usage),true),
          );
        }
        for (const fail of result.failed) {
          add("PARALLEL · " + fail.a + " failed", fail.error);
        }
        controller.signal.throwIfAborted();
        if (result.ok.length) {
          session.agent = agent;
          for (const item of result.ok)
            session.turns.push({at: Date.now(), q: team[item.a].task || request, role:team[item.a].write && parallelMode!=="plan"?"code":"review", workflowStep:"Parallel · "+item.a, a:team?.[item.a]?.a || item.a, model:team?.[item.a]?.model ?? db.choices[item.a] ?? "", text:item.res.text || "", usage:item.res.usage,promptSize:item.res.promptSize,leanAgy:item.res.leanAgy});
          db.sessions = [session, ...db.sessions.filter(s => s !== session)];
          safeSave();
        }
        const withDiff = result.ok.filter((x) => x.diff.trim());
        if (parallelMode !== "plan" && withDiff.length) {
          let patches = withDiff;
          if (compare) {
            const choice = await ask({
              title:"Apply changes from one comparison?",
              items:["Discard all", ...withDiff.map(x=>"Apply "+x.a+" ("+x.files.length+" files)")],
            });
            patches = choice ? [withDiff[choice-1]] : [];
          }
          const applied = new Set();
          for (const chosen of patches) {
            const missing = chosen.wait?.find(id=>withDiff.some(x=>x.a===id) && !applied.has(id));
            if (missing) {
              add("Skipped "+chosen.a, "Requires the patch from "+missing);
              continue;
            }
            const overlap=patches.filter(x=>applied.has(x.a) && !chosen.wait?.includes(x.a) && x.files.some(f=>chosen.files.includes(f)));
            if (!compare && await ask({
              title: chosen.a+" · "+team[chosen.a].task,
              details: (overlap.length?"Unexpected file overlap with "+overlap.map(x=>x.a).join(", ")+". Git will check for conflicts.\n":"")+chosen.files.join(", "),
              items:["Skip patch","Apply patch"],
            })!==1)continue;
            finishChanges ??= beginChanges(session, request);
            try {
              result.apply(chosen.diff);
              applied.add(chosen.a);
            } catch(error) {
              add("Could not apply "+chosen.a,error.message);
              continue;
            }
            const links = chosen.files.filter(file => existingFile(file)).map(file =>
              "[" + file.replace(/[\[\]\r\n]/g, " ") + "](" +
              encodeURIComponent(file).replaceAll("(", "%28").replaceAll(")", "%29") + ")"
            );
            add("Parallel", ["Applied changes from " + chosen.a + ".", ...links].join("\n"), true);
          }
        }
        return;
      }
      if (cmd === "/workflow" && arg.startsWith("export ")) {
        if (access === "plan")
          throw Error("Leave Plan mode before exporting.");
        const name = arg.slice(7).trim();
        const json = exportWorkflow(db.flows, name);
        const cleanName = name.replace(/^\//, "");
        const relFile = cleanName + ".tria-workflow.json";
        if (inspect(relFile) !== null)
          throw Error("Export destination already exists: " + relFile);
        fs.writeFileSync(relFile, json + "\n", { flag: "wx", mode: 0o600 });
        return add("Exported /" + cleanName, relFile + "\n\n" + json);
      }
      if (cmd === "/workflow" && arg.startsWith("import ")) {
        const target = arg.slice(7).trim();
        const raw = readDoc(target, 128000);
        const parsed = parseWorkflowImport(raw, agents);
        if (!validName(parsed.name, skills()) || specialists[parsed.name])
          throw Error("Workflow name conflicts with a command, agent or skill: " + parsed.name);
        const preview = parsed.steps
          .map(
            (s, i) =>
              `${i + 1}. ${s.a}${s.model ? "/" + s.model : ""} [${s.write ? "edit" : "read"}] — ${s.instruction.slice(0, 70)}`,
          )
          .join("\n");
        const ok = await ask({
          title: "Import workflow /" + parsed.name + "?\n" + preview,
          items: ["Cancel", "Import workflow"],
        });
        if (ok !== 1) return;
        db.flows[parsed.name] = parsed.steps;
        safeSave();
        return add("Imported /" + parsed.name, "Run /" + parsed.name + " [task]");
      }
      if (
        cmd === "/workflows" ||
        (cmd === "/workflow" && (!arg || arg === "new"))
      ) {
        try {
          refreshFlows();
          return await workflowMenu({
            specialists,
            db,
            ask,
            agent,
            save,
            add,
            set,
            settings,
            work,
            parallel: () => submit("/parallel", true),
            start: arg === "new",
          });
        } catch (error) {
          if (error.message.startsWith("Cancelled")) return;
          throw error;
        }
      }
      if (cmd === "/improve") return settings(true);
      if (cmd === "/role") {
        const [r, a, model, requested] = arg.split(/\s+/);
        if (!roles.includes(r) || !installed.includes(a) || !model)
          throw Error("Use /role plan codex MODEL_ID");
        const id = model === "default" ? "" : model;
        const effort = await selectEffort(
          a,
          id,
          ask,
          savedEffort(db, a, id),
          requested,
        );
        db.roles[r] = { a, model: id, effort };
        safeSave();
        return settings(r === "improve");
      }
      if (cmd === "/rules" || cmd === "/md") return docs();
      if (cmd === "/mcp" && !arg)
        return pick(
          "MCP · " + agent,
          [
            "List servers",
            "Test HTTP connection…",
            "Add HTTP server…",
            "Remove server…",
          ],
          (_, i) =>
            i
              ? set(["", "/mcp test ", "/mcp add ", "/mcp remove "][i])
              : void submitRef.current("/mcp list", true),
        );
      if (cmd === "/mcp") return servers(arg);
      if (cmd === "/skills") {
        const names = skillNames;
        if (!names.length)
          return add(
            "Skills",
            "Add .tria/skills/name/SKILL.md to this project, then type /name.",
          );
        return pick(
          "SKILLS",
          names.map((n) => "/" + n),
          (_, i) => set("/" + names[i] + " "),
        );
      }
      if (cmd === "/attach" && !arg) return attachments();
      if (cmd === "/effort")
        return await chooseModel(
          db.choices[agent] || "default",
          arg.toLowerCase(),
          true,
        );
      if (cmd === "/models" || cmd === "/model") {
        if (arg) return chooseModel(arg);
        work("Reading models");
        let ids = [];
        try {
          ids = await (desktop?desktopModels(agent):models(agent));
        } catch (e) {
          add("Model discovery", e.message.slice(0, 240));
        }
        const modelsList=[...new Set(["default",db.choices[agent]||"default",...(db.recent[agent]||[]),...ids]),"Enter custom ID…"];
        return pick(
          desktop ? "Model · "+agent : agent +
            "  ·  defaults, recent IDs & " +
            (["gemini", "claude", "free"].includes(agent)
              ? "configured models and aliases"
              : "CLI models"),
          modelsList,
          (v) => (v.endsWith("…") ? set("/model ") : chooseModel(v)),
          modelsList.indexOf(db.choices[agent]||"default"),
        );
      }
      if (
        cmd === "/attach" ||
        /^(['"]?)(\/|~\/|\.\.?\/|[a-zA-Z]:[\\/]).+\.(png|jpe?g|gif|webp|mp3|wav|m4a|aac|flac|ogg)['"]?$/i.test(
          input,
        )
      ) {
        if (files.length >= 4)
          throw Error("Four attachments per turn maximum.");
        return queue([...files, attach(cmd === "/attach" ? arg : input)]);
      }

      if (cmd === "/clear" && arg === "files") {
        discard(files);
        return queue([]);
      }
      if (cmd === "/new" || cmd === "/clear") {
        set("");
        stream("");
        setScrollOffset(0);
        resetScreen((v) => v + 1);
        write([]);

        restoreMode();
        switchChat();
        remember([]);
        trusted.current = "";
        discard(files);
        queue([]);
        safeSave();
        return add(
          "Fresh chat",
          "Next message starts a new provider thread. Usage totals stay unchanged. Earlier chats are in /resume.",
        );
      }
      if (cmd === "/resume" || cmd === "/search") {
        if (cmd === "/search" && !arg) return set("/search ");
        const matches = db.sessions.filter(
          (s) =>
            !arg ||
            [s.name, ...s.turns.flatMap((t) => [t.q, t.text])].some((x) =>
              x?.toLowerCase().includes(arg.toLowerCase()),
            ),
        );
        if (!matches.length) return add("History", "No matching saved chats.");
        const resume = (_, i) => {
          switchChat(matches[i]);
          // Keep the desktop sidebar stable while browsing. New turns move chats to the top.
          if (!desktop)
            db.sessions = [
              session,
              ...db.sessions.filter((s) => s !== session),
            ];
          safeSave();
          write([]);
          remember(historyOf(session));
          trusted.current = "";
          if (
            session.agent &&
            session.agent !== "free" &&
            installed.includes(session.agent)
          ) {
            rememberChoice(session.agent);
            restoreMode(session.agent);
            setAgent(session.agent);
          } else restoreMode();
          discard(files);
          queue([]);
          let previous;
          for (const t of session.turns) {
            if (
              !previous ||
              t.q !== previous.q ||
              (!["code", "review"].includes(t.role) &&
                previous.role !== "improve")
            )
              add("You", t.q);
            previous = t;
            add(
              (t.workflowStep ? t.workflowStep + " · " : "") + info(t),
              t.text,
              true,
              t.steps,
              tokenLine(tokens(t.usage), true),
            );
          }
        };
        if (Number.isInteger(resumeIndex) && matches[resumeIndex])
          return resume(null, resumeIndex);
        return pick(
          "Project history",
          matches.map(
            (s) => s.name || s.turns[0]?.q.slice(0, 55) || "Untitled",
          ),
          resume,
        );
      }
      if (cmd === "/context") {
        if (arg) {
          delete session.pins;
          session.notes = arg === "clear" ? "" : arg;
          safeSave();
        }
        return add(
          "Shared notes",
          session.notes || "No notes. Use /context followed by instructions.",
        );
      }
      if (cmd === "/files") {
        if(desktop)return desktop.toggleFiles();
        toggleFiles((open) => !open);
        return;
      }

      const named =
        cmd === "/skill"
          ? arg.split(/\s/)[0]
          : cmd.startsWith("/")
            ? cmd.slice(1)
            : "";
      let skill = "",
        q = ["/plan", "/team", "/workflow"].includes(cmd) ? arg : input;
      if (cmd.startsWith("/")) refreshFlows();
      const specialist = cmd !== "/skill" && !Object.hasOwn(db.flows, named) && specialists[named];
      const custom =
        cmd.startsWith("/") &&
        cmd !== "/skill" &&
        (specialist || Object.hasOwn(db.flows, named));
      if (specialist) q = arg || "Apply /" + named + " to the current project.";
      else if (custom) {
        q = arg || "/" + named;
        if (!session.name)
          session.name = "/" + named + (arg ? " · " + arg.slice(0, 40) : "");
      }
      const approving = cmd === "/approve";
      const planning = !approving && (cmd === "/plan" || access === "plan");
      if (approving) {
        if (!session.pendingPlan) throw Error("No saved plan in this chat.");
        if (access === "plan")
          throw Error("Choose an implementation /mode first, then /approve.");
        q = session.pendingPlan.q;
        add("Pending plan", session.pendingPlan.text);
      }
      if (
        !custom &&
        named &&
        !["/team", "/workflow", "/plan", "/approve"].includes(cmd)
      ) {
        const f = loadedSkills.get(named);
        if (!f) throw Error("Unknown command. Type / to explore.");
        const task = cmd === "/skill" ? arg.slice(named.length).trim() : arg;
        skill =
          "Skill file " +
          f +
          "\n" +
          readDoc(f).replaceAll("$ARGUMENTS", () => task);
        q = task || "Apply the " + named + " skill.";
      }
      if (cmd === "/plan" && !arg) return set("/plan ");
      if (cmd === "/team" && !arg) return set("/workflow ");
      const team = cmd === "/workflow" || cmd === "/team";
      const audio = files.some((x) => x.type.startsWith("audio"));
      const target =
        auto && audio
          ? ["agy", "gemini"].find((a) => installed.includes(a))
          : agent;
      if (!target) throw Error("Audio requires a Google CLI.");
      let steps = custom
        ? prepareFlow(named, specialist ? [specialist] : db.flows[named], q, loadedSkills)
        : stages(db, target, team || planning || approving);
      if (specialist && db.agentNotes?.[named]) steps[0].custom.instruction += "\nProject notes: " + db.agentNotes[named];
      if (custom && planning && steps.some((s) => s.role === "code")) {
        const firstWrite = steps.findIndex((s) => s.role === "code");
        if (!firstWrite)
          throw Error(
            "This workflow starts with edits. Leave Plan mode to run it.",
          );
        steps = steps.slice(0, firstWrite);
        add(
          "Plan mode",
          "Running only the read-only steps before the first edit.",
        );
      }
      if (!custom && planning)
        steps = steps.filter((s) => s.role === "plan" || s.role === "improve");
      if (approving)
        steps = steps.filter((s) => s.role === "code" || s.role === "review");
      if (approving) {
        const route = steps
          .map((s) => s.role + " · " + s.a + " / " + (s.model || "default"))
          .join(" → ");
        if (
          (await ask({
            title: "Run saved plan? " + route + " · " + access,
            items: ["Cancel", "Approve implementation"],
          })) !== 1
        )
          return;
      }
      if (steps.some((s) => !installed.includes(s.a)))
        throw Error(
          "A selected agent is unavailable. Check /workflow or /agent.",
        );
      if (
        audio &&
        steps.some(
          (s) => s.role !== "improve" && !["agy", "gemini"].includes(s.a),
        )
      )
        throw Error("Audio requires compatible Google stages.");
      if (steps.some((s) => s.a === "free") && agent !== "free")
        throw Error(
          "Select /free explicitly before using a Custom Gateway role.",
        );
      const route = steps.some((s) => ["claude", "free"].includes(s.a))
        ? claudeRoute()
        : "";
      if (route && trusted.current !== route) {
        const choice = await ask({
          title:
            "Claude Code · " +
            route +
            "\nSend this project context and attachments through your configured gateway?",
          items: ["Cancel", "Use gateway for this chat"],
        });
        if (choice !== 1) {
          restoreInput(input);
          return;
        }
        trusted.current = route;
      }
      const guard = policy();
      for (const item of files) guard.assert(item.f);
      const shared = fs.existsSync("TRIA.md") ? readDoc("TRIA.md", 24000) : "";
      controller = new AbortController();
      controller.permission = access;
      startedTask = true;
      controller.task = input;
      work("Starting…");
      if (access === "full") restoreMode();
      if (approving) {
        const missing = session.pendingPlan.files?.filter(
          (f) => !files.some((x) => path.basename(x.f) === f),
        );
        if (missing?.length)
          throw Error("Reattach files before approval: " + missing.join(", "));
      }
      const next =
        sentHistory.at(-1) === input
          ? sentHistory
          : [...sentHistory, input].slice(-100);
      remember(next);
      session.inputs = next;
      add(
        "You",
        input,
        false,
        undefined,
        "",
        files.map((item) => item.f),
      );
      setLiveSteps([]);
      let turnStartedAt = Date.now();
      setStartedAt(turnStartedAt);
      if (steps.some((s) => ["chat", "code"].includes(s.role)))
        finishChanges = beginChanges(session, input);
      const completed = await runWorkflow({
        q,
        files,
        session,
        steps,
        signal: controller.signal,
        mode: db.improve, budget:db.tokenBudget, leanAgy:db.leanAgy,
        access: planning ? "plan" : access,
        ask,
        approved: approving ? session.pendingPlan.text : undefined,
        async checkpoint(hasCode) {
          stream("");
          if (!hasCode) {
            add(
              "Plan saved",
              "Use /approve to implement or /reject to discard.",
            );
            return "hold";
          }
          const coder = steps.find((s) => s.role === "code");
          const i = await ask({
            title:
              "Implement with " +
              coder.a +
              " / " +
              (coder.model || "default") +
              effortLabel(coder.effort) +
              " · " +
              access +
              "?",
            items: ["Save for later", "Approve and continue", "Reject plan"],
          });
          if (i === 2) {
            delete session.pendingPlan;
            safeSave();
            add("Rejected", "No implementation started.");
          }
          if (i === 0) add("Plan saved", "Use /approve when ready.");
          return i === 1 ? "approve" : "hold";
        },
        work(label, permission) {
          controller.readStep = permission === "plan" && access !== "plan";
          work(label);
          if (label) {
            turnStartedAt = Date.now();
            setStartedAt(turnStartedAt);
          }
        },
        stream,
        shared,
        skill,
        rtk,
        guard,
        onNotice: add,
        permissionGuard,
        async authorize(provider, host) {
          if (trusted.current === host) return true;
          const answer = await ask({
            title:
              "Send project context to " + host + " through " + provider + "?",
            items: ["Cancel", "Use gateway for this chat"],
          });
          if (answer !== 1) return false;
          trusted.current = host;
          return true;
        },
        onStep(step, replace, index) {
          stream("");
          if (step.approved) add("Applied", "", false, [step]);
          else {
            if (replace && stageEvents.length)
              stageEvents[index ?? stageEvents.length - 1] = step;
            else stageEvents.push(step);
            setLiveSteps([...stageEvents]);
          }
          if (
            step.lines && step.detail &&
            ["File changed", "File removed"].includes(step.title) &&
            !guard.blocked(step.detail)
          ) {
            const entry = {
              path: step.detail,
              status: step.title === "File removed" ? "D" : "M",
              diff: step.lines.join("\n"),
            };
            setTouchedFiles(prev => [...prev.filter(f => f.path !== entry.path), entry]);
          }
        },
        onTurn(turn) {
          stageEvents = [];
          stream("");
          if (
            !turn.workflowStep &&
            turn.role === "code" &&
            (access !== "manual" || turn.steps?.some((s) => s.approved))
          )
            delete session.pendingPlan;
          db.lastAgent = agent;
          session.agent = agent;
          // Keep local diff contents out of the saved session.
          session.turns.push({
            ...turn,
            steps: turn.steps
              ?.filter((s) => !["Thinking", "Progress"].includes(s.title))
              .map(({ title, detail }) => ({ title, detail })),
          });
          db.sessions = [session, ...db.sessions.filter((s) => s !== session)];
          safeSave();
          const secs = Math.max(
            1,
            Math.floor((Date.now() - turnStartedAt) / 1000),
          );
          const list = Array.isArray(turn.steps) ? turn.steps : [];
          const reads = list.filter((x) => /^Reading\b/i.test(x.title)).length;
          const edits = new Set(
            list
              .filter((x) => ["File changed", "File removed"].includes(x.title))
              .map((x) => x.detail),
          ).size;
          const runs = list.filter((x) => /^Running\b/i.test(x.title)).length;
          const parts = [`${secs}s`];
          if (reads) parts.push(`read ${reads} file${reads === 1 ? "" : "s"}`);
          if (edits)
            parts.push(`edited ${edits} file${edits === 1 ? "" : "s"}`);
          if (runs) parts.push(`ran ${runs} command${runs === 1 ? "" : "s"}`);
          parts.push(tokenLine(tokens(turn.usage),true));
          const summary = parts.join("   ·   ");
          add(
            (turn.workflowStep
              ? turn.workflowStep + "  ·  "
              : turn.role === "chat"
                ? ""
                : turn.role.toUpperCase() + "  ·  ") + info(turn),
            turn.text,
            true,
            list.filter((step) => !step.approved),
            summary,
          );
          setLiveSteps([]);
        },
        preview() {
          return ask({
            title: "Send improved request?",
            items: ["Use improvement", "Use original", "Cancel"],
          });
        },
      });
      if (!completed) {
        if (!steps.some((s) => s.role === "plan")) restoreInput(input);
        return;
      }
      // Keep pasted attachment links valid until the session exits.
      if (!queued) queue([]);
    } catch (e) {
      if (!startedTask && e.message.startsWith("Cancelled")) return;
      if (startedTask && controller.signal.aborted) {
        add(
          "Stopped",
          controller.advance
            ? "Starting next queued prompt."
            : "Agent stopped.",
          false,
          stageEvents,
        );
        return;
      }
      if (
        startedTask &&
        controller &&
        !controller.signal.aborted &&
        !input.startsWith("/team ") &&
        !session.pendingPlan
      )
        restoreInput(input);
      const msg = advice(e);
      const cleanSteps = stageEvents
        .filter((s) => !["Thinking", "Progress"].includes(s.title))
        .map(({ title, detail }) => ({ title, detail }));
      add(
        "Request failed",
        msg.includes("headless mode cannot prompt for")
          ? "This Antigravity version cannot request approval. Update agy and check agy acp --help."
          : msg,
        false,
        cleanSteps,
        cleanSteps.length ? cleanSteps.length + " events" : "",
      );
    } finally {
      if(startedTask && db.tokenBudget && spent(session.turns)>=db.tokenBudget*.8)
        add("Session budget",spent(session.turns).toLocaleString()+" / "+db.tokenBudget.toLocaleString()+" reported input + output · /budget to adjust");
      if (finishChanges) {
        try {
          finishChanges();
          save();
        } catch (e) {
          add("Change tracking", advice(e));
        }
      }
      if (startedTask) {
        if (controller.signal.aborted) {
          pause(!controller.advance && promptQueueRef.current.length > 0);
          if (!queued) queue([]);
        }
        work("");
        stream("");
        setLiveSteps([]);
        setStartedAt(0);
        controller = null;
        refreshTouched();
      } else if (route === "turn" && !controller) work("");
    }
  }
  const start = Math.max(0, idx - 5);
  const [selection, selectCommand] = useState(0);
  const lastStudioRef = React.useRef("");
  React.useLayoutEffect(() => {
    if (!desktop) return;
    if (draft) {
      desktop.draft(
        display(pasteUnits.current) === draft
          ? expand(pasteUnits.current)
          : draft,
      );
      set("");
    }
    const emitStudio = () => {
      const snap = studioSnapshot({
        db,
        library,
        agent,
        access: selectedAccess,
        session,
        loadedSkills,
        installed,
        rtk,
        permissionGuard,local: !!enterWorkspace,
      });
      const serialized = JSON.stringify(snap);
      if (serialized !== lastStudioRef.current) {
        lastStudioRef.current = serialized;
        desktop.studio(snap);
      }
    };
    emitStudio();
    desktop.publish(
      {
        local:!!enterWorkspace,
        path: enterWorkspace ? "" : process.cwd(),
        name: enterWorkspace?"Local chats":path.basename(process.cwd()),
        agent,
        model: db.choices[agent],
        effort: currentEffort,
        mode: selectedAccess,
        busy,
        live,
        liveSteps,
        log,
        files: files.map(({ f }) => path.basename(f)),
        attachments:files.map(item=>({id:attachmentId(item),type:item.type})),
        showFiles,
        changes: touchedFiles,
        queued: promptQueue.length,
        jobs: background.jobs.size,
        voiceStatus,
        voiceFrame,
        current: db.sessions.indexOf(session),
        sessions: db.sessions.map(
          (s) => s.name || s.turns[0]?.q?.slice(0, 55) || "Untitled",
        ),
        sessionMeta: db.sessions.map((s) => ({
          a: s.agent || s.turns.at(-1)?.a || "",
          model: s.turns.at(-1)?.model || "",
        })),
        extras: [...flowNames, ...skillNames, ...Object.keys(specialists)],
      },
      (m) => {
        if (m.type === "shutdown") {
          controller?.abort();
          background.stopAll();
          recording.current?.cancel();
          app.exit();
          return;
        }
        if (m.type === "pick") {
          show(null);
          if (m.value === null) menu.cancel?.();
          else menu.choose(menu.items[m.value], m.value);
          return;
        }
        if(m.type==="voiceCancel"){recording.current?.cancel();return}
        if(m.type==="studio"&&["attachments.add","attachments.preview"].includes(m.action)){
          const reply=(ok,value)=>desktop.studioResult({id:m.id,ok,...(ok?{data:value}:{error:value})});
          try{
            if(m.action==="attachments.preview"){
              const item=files.find(f=>attachmentId(f)===m.key);
              if(!item?.type.startsWith("image/")||fs.lstatSync(item.f).isSymbolicLink())throw Error("Image unavailable.");
              policy().assert(item.f);
              if(fs.statSync(item.f).size>20*1024**2)throw Error("Image too large.");
              return reply(true,"data:"+item.type+";base64,"+fs.readFileSync(item.f,"base64"));
            }
            if(busy||controller)throw Error("Wait for the current turn before attaching files.");
            const paths=Array.isArray(m.paths)?m.paths:[];
            const count=m.image?1:paths.length;
            if(!count||files.length+count>4)throw Error("Choose up to four attachments per turn.");
            const additions=m.image?[pastedImage(m.image)]:paths.map(desktopAttachment);
            queue([...files,...additions]);return reply(true,null);
          }catch(e){return reply(false,e.message)}
        }
        if (m.type === "studio") {
          void handleStudioAction(m, {
            permissionGuard,save,busy:!!(busy||controller||menu||dialog),
            db,
            library,
            agent,
            access: selectedAccess,
            rtk,
            loadedSkills,
            installed,
            session,
            safeSave,
            rememberChoice,
            changeMode,
            switchTo,
            setAuto,
            refreshFlows,
            redraw,
            emitResult: (payload) => desktop.studioResult(payload),
            emitStudio: () => {
              lastStudioRef.current = "";
            },
          });
          return;
        }
        if (dialog || menu) return;
        if(m.type==="reveal" && enterWorkspace) void revealChatFolder().catch(e=>desktop.notice(e.message));
        if(m.type==="revert" && !busy && !controller && typeof m.path==="string")void submit("/undo",false,false,undefined,m.path);
        if (m.type === "send" && typeof m.text === "string")
          void submit(m.text);
        if (m.type === "resume" && !busy && Number.isInteger(m.index))
          void submit("/resume", false, false, m.index);
        if (m.type === "deleteSession" && !busy && Number.isInteger(m.index) && db.sessions[m.index]) {
          const [removed] = db.sessions.splice(m.index, 1);
          safeSave();
          if (removed === session) {
            const next = db.sessions[0];
            if (next) {
              void submit("/resume", false, false, 0);
            } else {
              session = { turns: [], inputs: [], notes: "" };
              db.sessions.unshift(session);
              write([]);
              setTouchedFiles([]);
              safeSave();
              redraw((n) => n + 1);
            }
          } else {
            redraw((n) => n + 1);
          }
        }
        if (m.type === "stop") stopTurn();
        if (m.type === "voice") void toggleRecording();
        if (m.type === "paste") pasteImage();
        if (m.type === "file" && typeof m.path === "string")
          void openEditor(m.path).catch((error) =>
            add("Editor", advice(error)),
          );
        if (m.type === "remove" && Number.isInteger(m.index) && files[m.index])
          removeFile(m.index);
        if (m.type === "cycle" && !busy)
          changeMode(cycle(agent, selectedAccess));
      },
      dialog,
      menu,
    );
  });
  const suggestions = voiceStatus ? [] : matchesFor(draft);
  const active = selection % suggestions.length || 0;
  const page = Math.min(6, Math.max(2, size.rows - 13));
  const first = Math.max(0, Math.min(active - 2, suggestions.length - page));
  const skillColor = "#f5b971";
  const loadedModelsLabel = installed.length
    ? installed
        .map((a) => a + ": " + (db.choices[a] || "default"))
        .join("  ·  ")
    : "no CLIs";
  const welcomeModels =
    loadedModelsLabel +
    (skillNames.length ? "  ·  " + skillNames.length + " skills" : "");
  const dialogRows = Math.max(7, Math.min(18, size.rows - files.length - 10));
  const voiceRows = Math.max(2, Math.min(8, Math.floor(size.rows / 4)));
  const draftRows = voiceStatus
    ? voiceRows + 1
    : Math.max(
        1,
        Math.ceil(
          (Array.from(draft).length + 4) / Math.max(12, size.cols - 4),
        ),
      );
  const chromeRows =
    3 +
    draftRows +
    files.length +
    (busy ? 1 : 0) +
    (promptQueue.length ? 1 : 0) +
    (background.jobs.size ? 1 : 0) +
    (menu ? Math.min(9, menu.items.length) + 2 : 0) +
    (!dialog && !menu && suggestions.length
      ? Math.min(page, suggestions.length) + 1
      : 0) +
    (dialog ? dialogLayout(dialog, size.cols - 6, dialogRows).used : 0);
  const viewRows = Math.max(4, size.rows - chromeRows);
  const paneWidth = showFiles
    ? Math.min(48, Math.max(28, Math.floor(size.cols * 0.38)))
    : 0;
  const transcriptLines = useMemo(
    () =>
      desktop ? [] : transcript({
        log,
        live: dialog
          ? live === "Working…"
            ? ""
            : live
          : startedAt &&
              busy &&
              !liveSteps.length &&
              (!live || live === "Working…")
            ? "Thinking…"
            : live,
        steps: dialog ? [] : liveSteps,
        expanded,
        width: size.cols - paneWidth,
        accent: purple,
        safe,
        format,
        models: welcomeModels,
        busy,
      }),
    [
      log,
      live,
      liveSteps,
      startedAt,
      expanded,
      dialog,
      size.cols,
      paneWidth,
      welcomeModels,
      busy,
    ],
  );
  if (desktop) return null;
  const maxScroll = Math.max(0, transcriptLines.length - viewRows);
  const clampedScroll = Math.min(scrollOffset, maxScroll);
  const endIdx = Math.max(0, transcriptLines.length - clampedScroll);
  const startIdx = Math.max(0, endIdx - viewRows);
  const visibleLines = transcriptLines.slice(startIdx, endIdx);
  const divider = "─".repeat(Math.max(10, size.cols - 2));
  const welcome =
    log.length === 1 && log[0].id === 0 && !busy && !clampedScroll;
  return (
    <Box flexDirection="column" height={size.rows} width={size.cols}>
      <Box flexDirection="row" height={viewRows} overflow="hidden" key={screen}>
        <Box
          flexDirection="column"
          width={size.cols - paneWidth}
          height={viewRows}
          overflow="hidden"
          flexShrink={0}
        >
          {welcome ? (
            <Message
              entry={log[0]}
              accent={purple}
              safe={safe}
              models={welcomeModels}
            />
          ) : (
            (highlight?.lines || visibleLines).map((line, i) => {
              const mark = highlight?.rows.get(i);
              return <Text key={startIdx + i} wrap="truncate">
                {mark ? <>{mark.left}<Text backgroundColor="#8be4dd" color="#10111b">{mark.middle || " "}</Text>{mark.right}</> : line || " "}
              </Text>;
            })
          )}
        </Box>
        {showFiles && (
          <FilesPane
            files={touchedFiles}
            index={fileIdx}
            accent={purple}
            width={paneWidth}
            height={viewRows}
            safe={safe}
          />
        )}
      </Box>
      <Box flexDirection="column" flexShrink={0}>
        <Box paddingX={1}>
          <Text dimColor>{divider}</Text>
        </Box>
        <Box flexDirection="column" paddingX={1}>
          {files.map((x, i) => (
            <Text key={i} color="yellow">
              ＋ {styleLinks(fileLink(x.f, safe(path.basename(x.f))))} · {x.type}
              {i === files.length - 1 && (
                <Text dimColor> · ⌫ remove last · Ctrl+A manage</Text>
              )}
            </Text>
          ))}
          {dialog ? (
            <Dialog
              key={dialog.key}
              ref={dialogInput}
              request={dialog}
              color={mint}
              width={size.cols - 6}
              rows={dialogRows}
              wheelMode={wheelMode}
              onPasteCommand={pasteText}
              pageChat={(up) =>
                scrollChat((up ? 1 : -1) * Math.max(1, viewRows - 1))
              }
            />
          ) : menu ? (
            <>
              <Text bold>{menu.title}</Text>
              {menu.items.slice(start, start + 9).map((m, i) => (
                <Text
                  key={i}
                  wrap="truncate"
                  backgroundColor={start + i === idx ? mint : undefined}
                  color={start + i === idx ? "#10111b" : undefined}
                >
                  {start + i === idx ? "› " : "  "}
                  {safe(m).padEnd(42)}{" "}
                </Text>
              ))}
            </>
          ) : (
            <>
              {busy && (
                <Text color={mint} wrap="truncate">
                  {"⠋⠙⠹⠸⠼⠴⠦⠧⠇⠏"[tick % 10]}{" "}
                  {startedAt
                    ? live && !["Working…", "Thinking…"].includes(live)
                      ? "Responding"
                      : "Working"
                    : safe(busy)}
                  {startedAt
                    ? " (" +
                      Math.max(0, Math.floor((Date.now() - startedAt) / 1000)) +
                      "s)"
                    : ""}
                  {startedAt
                    ? expanded
                      ? " · Ctrl+T collapse"
                      : " · Ctrl+T previous actions"
                    : ""}
                  {" · Ctrl+K tasks · Esc stop"}
                </Text>
              )}
              {background.jobs.size > 0 && (
                <Text color={mint} wrap="truncate">
                  ◷ Background ({background.jobs.size}) · Ctrl+K manage ·{" "}
                  {[...background.jobs.values()]
                    .map((j) => j.label)
                    .join(" · ")}
                </Text>
              )}
              {promptQueue.length > 0 && (
                <Text color="yellow" wrap="truncate">
                  ◷ {paused ? "Paused" : "Queued"} ({promptQueue.length}) ·{" "}
                  {controller ? "Ctrl+X next" : "/next"} ·{" "}
                  {safe(promptQueue[0].slice(0, 50))}
                </Text>
              )}
              <Box>
                {!voiceStatus && (
                  <Text color={purple} bold>
                    ❯{" "}
                  </Text>
                )}
                {voiceStatus ? (
                  <VoiceInput
                    status={voiceStatus}
                    frame={voiceFrame}
                    rows={voiceRows}
                    width={Math.max(10, size.cols - 2)}
                    color={mint}
                  />
                ) : (
                  <TextInput
                    value={draft}
                    onPasteCommand={
                      busy
                        ? pasteText
                        : () => pasteImage(true)
                    }
                    onMediaPath={
                      !busy
                        ? (file) => {
                            try {
                              enqueue(attach(file));
                              return true;
                            } catch {
                              return false;
                            }
                          }
                        : undefined
                    }
                    pasteUnits={pasteUnits}
                    history={sentHistory}
                    onChange={(v) => {
                      selectCommand(0);
                      set(v);
                    }}
                    onSubmit={(line) => {
                      const matches = matchesFor(line);
                      const choice = matches[line === draft ? active : 0];
                      selectCommand(0);
                      if (choice && (loadedSkills.has(choice) || specialists[choice])) {
                        set("/" + choice + " ");
                        return;
                      }
                      return submit(choice ? "/" + choice : line);
                    }}
                    placeholder={
                      busy
                        ? "Type to queue next message…"
                        : "Ask anything…  / commands · Ctrl+A attach · Ctrl+R talk" +
                          (wheelMode ? " · Drag to copy" : " · Native selection")
                    }
                  />
                )}
              </Box>
            </>
          )}
        </Box>
        <Box paddingX={1}>
          <Text dimColor>{divider}</Text>
        </Box>
        {!dialog &&
          !menu &&
          suggestions.slice(first, first + page).map((name, i) => {
            const isSkill = loadedSkills.has(name);
            const selected = first + i === active;
            return (
              <Text
                key={name}
                wrap="truncate"
                backgroundColor={
                  selected ? (isSkill ? skillColor : mint) : undefined
                }
                color={selected ? "#10111b" : isSkill ? skillColor : undefined}
              >
                {selected ? "› " : "  "}
                {("/" + name).padEnd(16)}
                {isSkill
                  ? "skill"
                  : flowNames.includes(name)
                    ? "workflow · " + db.flows[name].length + " steps"
                    : specialists[name] ? "agent · " + specialists[name].a : allCommands[name]}
              </Text>
            );
          })}
        {(menu || (suggestions.length > 0 && !busy && !dialog)) && (
          <Text dimColor>
            {" "}
            ↑↓ move Enter select Esc dismiss
            {!menu ? "   " + (active + 1) + "/" + suggestions.length : ""}
          </Text>
        )}
      </Box>
      {exitPending ? (
        <Text color={purple} bold wrap="truncate"> Press Ctrl+C again within 2s to quit · Any other key cancels</Text>
      ) : <Status
        label={safe(
          info({
            a: agent,
            model: db.choices[agent] || "default",
            effort: currentEffort,
          }),
        )}
        mode={
          busy && controller?.permission
            ? controller.permission + (controller.readStep ? " · read step" : "")
            : selectedAccess
        }
        improve={db.improve}
        turns={session.turns} budget={db.tokenBudget}
        accent={purple}
        scroll={clampedScroll}
        touched={touchedFiles.length}
        filesOpen={showFiles}
      />}
    </Box>
  );
}
async function handoff(pending) {
  if (typeof pending === "string" || pending.install) {
    const a = pending.install || pending;
    if (pending.install) {
      installProvider(a);
      refreshProviders();
      if (!installed.includes(a))
        throw Error("CLI not detected after installation.");
    }
    authenticate(a);
    db.lastAgent = a;
    savePreferences(a);
    activated = a;
  } else await openGoogle(pending);
}
if(process.argv[2]==="--desktop-terminal"){
  await handoff(JSON.parse(Buffer.from(process.argv[3],"base64url")).request);
}
else if (process.argv[2] === "--desktop-worker") {
  const desktop=desktopBridge();
  await render(<App desktop={desktop}/>,desktop.options).waitUntilExit();
  process.exit();
}
else if (process.argv[2] === "--rtk" && process.platform!=="darwin") console.error("Automatic RTK installation is available on macOS only.");
else if (process.argv[2] === "--rtk")
  execFileSync(
    "sh",
    [fileURLToPath(new URL("../../setup-rtk.sh", import.meta.url))],
    { stdio: "inherit" },
  );
else if (process.argv[2] === "--doctor") console.log(safe(await doctor()));
else if (process.argv[2] === "workflow" && process.argv[3] === "export") {
  console.log(exportWorkflow(db.flows, process.argv[4]));
} else if (process.argv[2] === "workflow" && process.argv[3] === "import") {
  const file = process.argv[4];
  if (!file) throw Error("Use: tria workflow import ./file.json");
  const parsed = parseWorkflowImport(readDoc(file, 128000), agents);
  if (!validName(parsed.name, skills()) || Object.hasOwn(library.flows,parsed.name))
    throw Error("Workflow name conflicts with a command, agent or skill: " + parsed.name);
  console.log(
    parsed.steps
      .map((s, i) => `${i + 1}. ${s.a}${s.model ? "/" + s.model : ""} [${s.write ? "edit" : "read"}]: ${s.instruction}`)
      .join("\n"),
  );
  db.flows[parsed.name] = parsed.steps;
  save();
  console.log("Imported /" + parsed.name);
}
else if (process.argv[2] === "--version") console.log("0.8.0-beta.2");
else if (process.argv[2] === "--help") console.log(help);
else if (process.argv[2] === "--usage") {
  for (const a of installed)
    try {
      console.log(a, safe(await limits(a)));
    } catch (e) {
      console.log(a, "Unavailable:", safe(e.message.slice(0, 180)));
    }
  if (!installed.length) console.log("No supported CLIs on PATH.");
} else if (!process.stdin.isTTY)
  console.error("Run tria in an interactive terminal.");
else {
  const enterShell = () => process.stdout.write(enterChat);
  const leaveShell = () => process.stdout.write(leaveChat);
  process.on("exit", leaveShell);
  do {
    pending = null;
    enterShell();
    try {
      await render(<App />, { exitOnCtrlC: false }).waitUntilExit();
    } finally {
      leaveShell();
    }
    handoffError = "";
    if (pending)
      try {
        await handoff(pending);
      } catch (e) {
        handoffError = safe(e.message);
      }
  } while (pending);
}
