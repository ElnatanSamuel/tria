#!/usr/bin/env node
import VoiceInput from "./VoiceInput.mjs";
import { whisperConfig } from "./whisper.mjs";
import { dictate, appendTranscript } from "./dictation.mjs";
import { BackgroundTasks, commandRoute } from "../core/tasks.mjs";
import { mcp, mcpArgs } from "../core/tools.mjs";
import { selectEffort } from "./effort.mjs";
import { effortLabel, savedEffort } from "../agents/effort.mjs";
import { effortKey } from "../agents/effort.mjs";
import { copyText, copyToClipboard, mouseMode } from "./clipboard.mjs";
import { doctor, testMcp, advice } from "../core/diagnostics.mjs";
import { updateInstall } from "../core/update.mjs";
import { beginChanges, undo } from "../core/changes.mjs";
import { formatRecord } from "../core/record.mjs";
import { createPermissionGuard } from "../agents/permissions.mjs";
import { exportWorkflow, parseWorkflowImport } from "../core/flow-store.mjs";
import { runParallel } from "../core/parallel.mjs";
import { openEditor } from "./links.mjs";
import { workflowMenu, prepareFlow, validName } from "./workflows.mjs";
import { transcript } from "./transcript.mjs";
import { fileLink, linkMarkdown } from "./links.mjs";
import { checkpoint } from "../core/checkpoint.mjs";
import {
  queuedAccess,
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
import { authenticate, hasRtk } from "../agents/setup.mjs";
import { discard, paste, receive } from "../core/media.mjs";
import {
  commands,
  settingsCommands,
  themes,
  skills,
  roles,
  stages,
  readDoc,
} from "../core/tools.mjs";
import { usageLine, formatLimits } from "../core/usage.mjs";
import { inspect } from "../agents/manual.mjs";
import { claudeRoute, gatewayConfigured } from "../agents/profiles.mjs";
import React, { useState, useEffect, useMemo } from "react";
import { render, Box, Text, useInput, useApp } from "ink";
import TextInput from "./Prompt.mjs";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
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
const { db, save, refreshFlows } = openProject();
if (!process.env.TRIA_IDE && db.editor) process.env.TRIA_IDE = db.editor;
let activated = null;
let session = (!db.freshChat && db.sessions[0]) || { turns: [], notes: "" };
let controller,
  seq = 0,
  pending;
const rtk = hasRtk();
db.roles ??= {};
db.flows ??= {};
const permissionGuard = createPermissionGuard(db, save);
let [purple, mint] = themes[db.theme] || themes.Dark;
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
  "Drag to select · Ctrl+Y copy answer · /copy for more · PgUp/PgDn scroll\nShift+Tab mode · Ctrl+T details · Ctrl+E editor · Esc stop\n" +
  Object.entries(commands)
    .map(([k, v]) => ("/" + k).padEnd(14) + v)
    .join("\n") +
  "\n\nUse /workflow new to create a slash command. Run /workflow TASK to execute plan → code → review.\nRun /settings for mode, auth, improve, themes, rules, mcp, skills & git tools.";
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
function App() {
  const app = useApp();

  const [theme, paint] = useState(db.theme || "Dark");
  const [dialog, openDialog] = useState(null);
  const [voiceStatus, voiceState] = useState("");
  const [voiceFrame, frame] = useState(null);
  const recording = React.useRef(null);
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
        set((previous) => appendTranscript(previous, transcript));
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
  const [selectedAccess, changeMode] = useState("manual");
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
    [auto, setAuto] = useState(false);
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
      save();
    }
  }, [showFiles]);
  const [fileIdx, setFileIdx] = useState(0);
  const [touchedFiles, setTouchedFiles] = useState([]);
  const refreshTouched = React.useCallback(async () => {
    try {
      const { blocked } = policy();
      const raw = await exec(
        "git",
        ["status", "--porcelain", "-z", "--no-renames", "-uall"],
        true,
      );
      const entries = raw
        .split("\0")
        .filter(Boolean)
        .map((line) => ({
          status: line.slice(0, 2).trim() || "M",
          path: line.slice(3),
        }))
        .filter((x) => x.path && !blocked(x.path));
      if (!showFiles) {
        setTouchedFiles(entries);
        return;
      }
      const numRaw = await exec("git", [
        "diff",
        "--numstat",
        "--relative",
        "HEAD",
      ]).catch(() => "");
      const stats = new Map();
      for (const l of numRaw.split("\n").filter(Boolean)) {
        const [a, r, p] = l.split("\t");
        if (p) stats.set(p, { added: Number(a) || 0, removed: Number(r) || 0 });
      }
      const next = await Promise.all(
        entries.slice(0, 30).map(async (e) => {
          const st = stats.get(e.path) || { added: 0, removed: 0 };
          let diff = "";
          if (e.status !== "??") {
            diff = await exec("git", [
              "--literal-pathspecs",
              "diff",
              "--relative",
              "--no-ext-diff",
              "HEAD",
              "--",
              e.path,
            ]).catch(() => "");
          }
          return { ...e, ...st, diff };
        }),
      );
      setTouchedFiles(next);
      setFileIdx((i) => Math.min(i, Math.max(0, next.length - 1)));
    } catch {
      setTouchedFiles([]);
    }
  }, [showFiles]);
  useEffect(() => {
    void refreshTouched();
  }, [refreshTouched]);
  const trusted = React.useRef("");
  const [screen, resetScreen] = useState(0);
  const [log, write] = useState([
    {
      id: 0,
      title: "Tria",
      body: session.turns.length
        ? "Resumed · " + session.turns[0].q.slice(0, 48)
        : installed.length
          ? "Type / for commands & skills    ↑↓ history    Shift+Tab mode"
          : "Use /tools → auth to set up your first agent.",
    },
  ]);
  const loadedSkills = useMemo(() => {
    try {
      return skills();
    } catch {
      return new Map();
    }
  }, []);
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
    write((l) => [
      ...l,
      { id: ++seq, title, body, rich, steps, summary, attachments },
    ]);
    setScrollOffset(0);
  };
  const pick = (title, items, choose) => {
    index(0);
    show({ title, items, choose });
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
  const switchTo = (a) => {
    changeMode((current) => (current === "plan" ? "plan" : "manual"));
    if (a === "free") {
      if (!gatewayConfigured())
        return add(
          "Claude Code",
          "No gateway detected. Select /claude to use your normal Claude Code configuration.",
        );
    }
    db.lastAgent = a;
    save();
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
    db.lastAgent = agent;
    db.choices[agent] = m === "default" ? "" : m;
    if (db.choices[agent])
      db.recent[agent] = [...new Set([m, ...(db.recent[agent] || [])])].slice(
        0,
        10,
      );
    save();
    if (!explicit) setAuto(false);
    add("Model", agent + " / " + (model || "default") + effortLabel(effort));
  };
  useEffect(() => {
    if (busy) {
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
    save,
    db,
  });
  const shortcuts = primary;
  const matchesFor = (line) =>
    line === "/"
      ? shortcuts
      : slashMatches(line, commands, [...flowNames, ...skillNames]);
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
    if (process.platform !== "darwin") return "";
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
    const choices = [
      { id: "en", label: "Whisper · English", engine: "whisper" },
      { id: "am", label: "Whisper · አማርኛ (Amharic)", engine: "whisper" },
      { id: "apple", label: "Apple · Mac system language", engine: "apple" },
    ];
    const selected =
      db.voiceEngine === "apple"
        ? "apple"
        : db.voiceLanguage ||
          process.env.TRIA_WHISPER_LANGUAGE ||
          (whisperConfig() ? "en" : "apple");
    const available = (choice) =>
      choice.engine === "apple" || !!whisperConfig(choice.id);
    const apply = (choice) => {
      if (!choice)
        return add("Dictation", "Choose /voice am, /voice en or /voice apple.");
      if (!available(choice))
        return add(
          "Whisper",
          choice.id === "am"
            ? "Place an Amharic Whisper model at ~/.tria-cli/voice/ggml-amharic.bin and install whisper-cli. See README for setup."
            : "Install whisper-cli and set TRIA_WHISPER_MODEL to the absolute model path.",
        );
      db.voiceEngine = choice.engine;
      db.voiceLanguage = choice.engine === "apple" ? undefined : choice.id;
      save();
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
      ...(process.platform === "darwin"
        ? [
            ["Transcribe microphone · Ctrl+R", toggleRecording],
            ["Dictation language and engine…", () => voiceMenu()],
          ]
        : []),
      ...(process.platform === "darwin"
        ? [["Paste image from clipboard", () => pasteImage()]]
        : []),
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
  function toggleMouse(enabled) {
    db.mouseScroll = enabled;
    save();
    process.stdout.write(mouseMode(enabled));
    redraw((n) => n + 1);
  }
  async function pickFile() {
    if (process.platform !== "darwin") {
      try {
        const file = await ask({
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
  useInput(React.useCallback((s, k) => keyboard.current?.(s, k), []));
  React.useLayoutEffect(() => {
    keyboard.current = (s, k) => {
      if (k.ctrl && s === "y" && !dialog) {
        copy("answer");
        return;
      }
      if (k.ctrl && s === "c") {
        recording.current?.cancel();
        background.stopAll();
        controller?.abort();
        app.exit();
        return;
      }
      if (k.ctrl && s === "b") return toggleMouse(db.mouseScroll === false);
      const wheel = s.match(/^\x1b?\[<(64|65);\d+;\d+M$/);
      if (wheel) {
        scrollChat(wheel[1] === "64" ? 3 : -3);
        return;
      }
      const click = s.match(/^\x1b?\[<0;(\d+);(\d+)M$/);
      if (click) {
        const col = Number(click[1]),
          row = Number(click[2]);
        if (row >= size.rows) {
          setScrollOffset(0);
          return;
        }
        if (
          showFiles &&
          col > size.cols - paneWidth &&
          row >= 2 &&
          row < 2 + touchedFiles.length
        ) {
          setFileIdx(row - 2);
          return;
        }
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
      const chatPage = modal && k.ctrl && (s === "p" || s === "n");
      if (chatPage || ((k.pageUp || k.pageDown) && !modal)) {
        scrollChat(
          (k.pageUp || s === "p" ? 1 : -1) * Math.max(1, viewRows - 1),
        );
        return;
      }
      if (modal) {
        if (dialog && dialog === dialogs.current[0])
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
      if (suggestions.length && (k.upArrow || k.downArrow)) {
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
        changeMode((current) => cycle(agent, current));
        return;
      }
      if (k.tab) return actions();
      if (k.ctrl && s === "g") chooseAgent();
      if (k.ctrl && s === "p") void submit("/model", true);
    };
  });
  function chooseAgent() {
    pick(
      "Select agent",
      agents.map(
        (a) =>
          (a === "free" ? "Custom Gateway · experimental" : a) +
          (installed.includes(a) ? "" : "  ·  missing"),
      ),
      (_, i) => switchTo(agents[i]),
    );
  }
  async function submit(raw, keep = false, queued = false) {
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
                : "Run tria --rtk in your shell.",
            ];
          if (cmd === "/usage") {
            const lines = [usageLine(db.sessions, size.cols)];
            if (installed.includes(agent)) {
              try {
                lines.push(
                  "",
                  agent + " limits",
                  formatLimits(safe(await limits(agent, signal))),
                );
              } catch (e) {
                lines.push(
                  agent + " limits · " + safe(e.message.slice(0, 180)),
                );
              }
            }
            return ["Usage", lines.join("\n")];
          }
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
                title: "Usage",
                details: safe(text),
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
        if (arg && !["scroll", "select"].includes(arg))
          return add("Mouse", "Use /mouse scroll or /mouse select.");
        toggleMouse(arg ? arg === "scroll" : !db.mouseScroll);
        return add(
          "Mouse",
          db.mouseScroll
            ? "Wheel scrolling enabled. Use /mouse select for drag selection."
            : "Drag to highlight text. Use Cmd+C on macOS or Ctrl+Shift+C on Linux. PgUp/PgDn scroll.",
        );
      }
      if (cmd === "/update") {
        work("Checking release");
        return add("Update", await updateInstall(arg, ask));
      }
      if (cmd === "/editor") {
        const choices = [
          "auto",
          "system",
          "code",
          "cursor",
          "zed",
          "idea",
          "webstorm",
          "xcode",
        ];
        const apply = (name) => {
          if (!choices.includes(name)) return add("Editor", choices.join(", "));
          if (name === "auto") {
            delete db.editor;
            delete process.env.TRIA_IDE;
          } else process.env.TRIA_IDE = db.editor = name;
          save();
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
        return add("Undo", await undo(session, ask));
      }
      if (cmd === "/rename") {
        if (!session.turns.length)
          return add("History", "Send a message before naming this chat.");
        if (!arg) return set("/rename ");
        session.name = arg.slice(0, 100);
        save();
        return add("Chat renamed", session.name);
      }
      if (cmd === "/export") {
        if (access === "plan") throw Error("Leave Plan mode before exporting.");
        const file = arg || "tria-chat-" + Date.now() + ".md";
        if (inspect(file) !== null)
          throw Error("Export destination already exists.");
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
        db.freshChat = true;
        save();
        session = { turns: [], notes: "" };
        remember([]);
        write([]);
        trusted.current = "";
        changeMode((current) => (current === "plan" ? "plan" : "manual"));
        discard(files);
        queue([]);
        return add("Deleted", "Started a new chat.");
      }
      if (cmd === "/tools" || cmd === "/settings") {
        const names = Object.keys(settingsCommands);
        return pick(
          "More tools",
          names.map((k) => ("/" + k).padEnd(13) + settingsCommands[k]),
          (_, i) => void submitRef.current("/" + names[i], true),
        );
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
        );
      }
      if (cmd === "/native") {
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
        pending = {
          agent,
          id,
          model,
          flags: [
            ...cliFlags(agent, access === "manual" ? "plan" : access, id),
            ...(currentEffort ? ["--effort", currentEffort] : []),
          ],
        };
        return app.exit();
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
        save();
        return add(
          "Detached",
          "Retained chat history. New native threads will start next turn.",
        );
      }
      if (cmd === "/reject") {
        delete session.pendingPlan;
        save();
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
      if (cmd === "/auth") {
        refreshProviders();
        const names = Object.keys(providers);
        const start = (a) => {
          if (!Object.hasOwn(providers, a))
            return add("Sign in", "Choose codex, claude, agy or gemini.");
          const { label, pkg, guide } = providers[a];
          if (installed.includes(a)) {
            pending = a;
            return app.exit();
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
                pending = { install: a };
                app.exit();
              }
            },
          );
        };
        if (arg) return start(arg.toLowerCase());
        return pick(
          "Choose one · Google users exit the native CLI after login",
          names.map(
            (a) =>
              providers[a].label +
              "   ·   " +
              (installed.includes(a)
                ? "installed · sign in"
                : providers[a].pkg
                  ? "install & sign in"
                  : "install guide"),
          ),
          (_, i) => start(names[i]),
        );
      }
      if (cmd === "/exit") return app.exit();
      if (cmd === "/help") return add("Commands", help);
      if (cmd === "/agent") return chooseAgent();
      if (cmd.startsWith("/") && agents.includes(cmd.slice(1)))
        return switchTo(cmd.slice(1));
      if (cmd === "/auto") {
        setAuto(!auto);
        return add(
          "Auto routing",
          "Audio → Google · other turns → selected installed agent. No silent retries.",
        );
      }
      if (cmd === "/roles") return settings();
      if (cmd === "/parallel") {
        if (!arg) return set("/parallel ");
        const candidates = installed.filter((a) => a !== "free");
        if (!candidates.length) throw Error("No installed agents found.");
        controller = new AbortController();
        startedTask = true;
        setLiveSteps([]);
        setStartedAt(Date.now());
        add("You", input);
        const result = await runParallel({
          task: arg,
          agents: candidates.slice(0, 3),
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
            item.res.text + (item.diff ? "\n\n```diff\n" + item.diff.slice(0, 4000) + "\n```" : ""),
            true,
          );
        }
        for (const fail of result.failed) {
          add("PARALLEL · " + fail.a + " failed", fail.error);
        }
        const withDiff = result.ok.filter((x) => x.diff.trim());
        if (withDiff.length) {
          const choice = await ask({
            title: "Apply changes from a parallel worktree?",
            items: [
              "Discard all",
              ...withDiff.map((x) => `Apply ${x.a} (${x.files.length} files)`),
            ],
          });
          if (choice >= 1) {
            result.apply(withDiff[choice - 1].diff);
            void refreshTouched();
            add("Parallel", "Applied changes from " + withDiff[choice - 1].a + ".");
          }
        }
        return;
      }
      if (cmd === "/workflow" && arg.startsWith("export ")) {
        const name = arg.slice(7).trim();
        const json = exportWorkflow(db.flows, name);
        const cleanName = name.replace(/^\//, "");
        const relFile = cleanName + ".tria-workflow.json";
        const outFile = inspect(relFile).absolute;
        fs.writeFileSync(outFile, json + "\n", { flag: "wx", mode: 0o600 });
        return add("Exported /" + cleanName, outFile + "\n\n" + json);
      }
      if (cmd === "/workflow" && arg.startsWith("import ")) {
        const target = arg.slice(7).trim();
        const raw = readDoc(target, 128000);
        const parsed = parseWorkflowImport(raw, agents);
        if (!validName(parsed.name, skills()))
          throw Error("Workflow name conflicts with a built-in command or skill: " + parsed.name);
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
        save();
        return add("Imported /" + parsed.name, "Run /" + parsed.name + " [task]");
      }
      if (
        cmd === "/workflows" ||
        (cmd === "/workflow" && (!arg || arg === "new"))
      ) {
        try {
          refreshFlows();
          return await workflowMenu({
            db,
            ask,
            agent,
            save,
            add,
            set,
            settings,
            work,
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
        save();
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
      if (cmd === "/themes" || cmd === "/theme") {
        const apply = (name) => {
          db.theme = name;
          [purple, mint] = themes[name];
          paint(name);
          save();
        };
        return pick(
          "COLOR THEME",
          Object.keys(themes).map((n) => n + (n === theme ? "   ●" : "")),
          (_, i) => apply(Object.keys(themes)[i]),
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
          ids = await models(agent);
        } catch (e) {
          add("Model discovery", e.message.slice(0, 240));
        }
        return pick(
          agent +
            "  ·  defaults, recent IDs & " +
            (["gemini", "claude", "free"].includes(agent)
              ? "configured models and aliases"
              : "CLI models"),
          [
            ...new Set(["default", ...(db.recent[agent] || []), ...ids]),
            "Enter custom ID…",
          ],
          (v) => (v.endsWith("…") ? set("/model ") : chooseModel(v)),
        );
      }
      if (
        cmd === "/attach" ||
        /^(['"]?)(\/|~\/|\.\.?\/).+\.(png|jpe?g|gif|webp|mp3|wav|m4a|aac|flac|ogg)['"]?$/i.test(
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
        setAuto(false);
        stream("");
        setScrollOffset(0);
        if (cmd === "/clear") {
          resetScreen((v) => v + 1);
          write([]);
        }

        changeMode((current) => (current === "plan" ? "plan" : "manual"));
        session = { turns: [], notes: "" };
        remember([]);
        trusted.current = "";
        discard(files);
        queue([]);
        db.freshChat = true;
        save();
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
        return pick(
          "Project history",
          matches.map(
            (s) => s.name || s.turns[0]?.q.slice(0, 55) || "Untitled",
          ),
          (_, i) => {
            session = matches[i];
            delete db.freshChat;
            db.sessions = [
              session,
              ...db.sessions.filter((s) => s !== session),
            ];
            save();
            write([]);
            remember(historyOf(session));
            trusted.current = "";
            changeMode((current) => (current === "plan" ? "plan" : "manual"));
            setAuto(false);
            if (
              session.agent &&
              session.agent !== "free" &&
              installed.includes(session.agent)
            ) {
              db.lastAgent = session.agent;
              save();
              setAgent(session.agent);
            }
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
                t.steps?.length ? t.steps.length + " actions" : "",
              );
            }
          },
        );
      }
      if (cmd === "/context") {
        if (arg) {
          session.notes = arg === "clear" ? "" : arg;
          save();
        }
        return add(
          "Shared notes",
          session.notes || "No notes. Use /context followed by instructions.",
        );
      }
      if (cmd === "/files") {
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
      const custom =
        cmd.startsWith("/") &&
        cmd !== "/skill" &&
        Object.hasOwn(db.flows, named);
      if (custom) q = arg || "Run the saved workflow on the current project.";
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
        ? prepareFlow(named, db.flows[named], q)
        : stages(db, target, team || planning || approving);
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
          set(input);
          return;
        }
        trusted.current = route;
      }
      const guard = policy();
      for (const item of files) guard.assert(item.f);
      const shared = fs.existsSync("TRIA.md") ? readDoc("TRIA.md", 24000) : "";
      controller = new AbortController();
      controller.permission = planning ? "plan" : access;
      startedTask = true;
      controller.task = input;
      work("Starting…");
      if (access === "full") changeMode("manual");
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
        mode: db.improve,
        access,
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
            save();
            add("Rejected", "No implementation started.");
          }
          if (i === 0) add("Plan saved", "Use /approve when ready.");
          return i === 1 ? "approve" : "hold";
        },
        work(label, permission) {
          if (permission) controller.permission = permission;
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
          if (step.lines && showFiles) void refreshTouched();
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
          delete db.freshChat;
          db.sessions = [session, ...db.sessions.filter((s) => s !== session)];
          save();
          void refreshTouched();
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
        if (!steps.some((s) => s.role === "plan")) set(input);
        return;
      }
      // Keep pasted attachment links valid until the session exits.
      if (!queued) queue([]);
    } catch (e) {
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
        set(input);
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
        void refreshTouched();
      } else if (route === "turn" && !controller) work("");
    }
  }
  const start = Math.max(0, idx - 5);
  const [selection, selectCommand] = useState(0);
  const suggestions = voiceStatus ? [] : matchesFor(draft);
  const active = selection % suggestions.length || 0;
  const page = Math.min(6, Math.max(2, size.rows - 13));
  const first = Math.max(0, Math.min(active - 2, suggestions.length - page));
  const skillColor = theme === "Light" ? "#9a6700" : "#f5b971";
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
      transcript({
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
        theme,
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
      theme,
      welcomeModels,
      busy,
    ],
  );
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
            visibleLines.map((line, i) => (
              <Text key={startIdx + i} wrap="truncate">
                {line || " "}
              </Text>
            ))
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
              ＋ {fileLink(x.f, safe(path.basename(x.f)))} · {x.type}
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
              wheelMode={db.mouseScroll !== false}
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
                        : process.platform === "darwin"
                          ? () => pasteImage(true)
                          : undefined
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
                    history={sentHistory}
                    browsingCommands={suggestions.length > 0}
                    onChange={(v) => {
                      selectCommand(0);
                      set(v);
                    }}
                    onSubmit={(line) => {
                      const matches = matchesFor(line);
                      const choice = matches[line === draft ? active : 0];
                      selectCommand(0);
                      if (choice && loadedSkills.has(choice)) {
                        set("/" + choice + " ");
                        return;
                      }
                      return submit(choice ? "/" + choice : line);
                    }}
                    placeholder={
                      busy
                        ? "Type to queue next message…"
                        : "Ask anything…  / commands · Ctrl+A attach · Ctrl+R talk · Ctrl+B " +
                          (db.mouseScroll !== false ? "select" : "wheel")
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
                    : commands[name]}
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
      <Status
        label={safe(
          info({
            a: agent,
            model: db.choices[agent] || "default",
            effort: currentEffort,
          }),
        )}
        mode={
          busy && controller?.permission
            ? controller.permission
            : selectedAccess
        }
        improve={db.improve}
        sessions={db.sessions}
        accent={purple}
        scroll={clampedScroll}
        touched={touchedFiles.length}
        filesOpen={showFiles}
      />
    </Box>
  );
}
if (process.argv[2] === "--rtk")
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
  if (!validName(parsed.name, skills()))
    throw Error("Workflow name conflicts with a built-in command or skill: " + parsed.name);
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
  const enterShell = () =>
    process.stdout.write(
      "\x1b[?1049h" + mouseMode(db.mouseScroll !== false) + "\x1b[2J\x1b[H",
    );
  const leaveShell = () =>
    process.stdout.write("\x1b[?1000l\x1b[?1006l\x1b[?25h\x1b[?1049l");
  process.on("exit", leaveShell);
  do {
    pending = null;
    enterShell();
    try {
      await render(<App />, { exitOnCtrlC: false }).waitUntilExit();
    } finally {
      leaveShell();
    }
    if (pending)
      try {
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
          save();
          activated = a;
        } else openGoogle(pending);
      } catch (e) {
        console.error(e.message);
      }
  } while (pending);
}
