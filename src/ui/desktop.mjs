import { PassThrough, Writable } from "node:stream";
import { createInterface } from "node:readline";
import { execFileSync, spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { approvalView } from "./approval.mjs";
import { diffNotebookText, isNotebookPath, scanDiffSecrets } from "../core/safety.mjs";

const diffCache = new Map();
const MAX_DIFF_CACHE = 100;
function liveDiff(filePath) {
  let sig = "";
  try {
    const abs = path.resolve(process.cwd(), filePath);
    const st = fs.statSync(abs);
    sig = `${st.mtimeMs}:${st.size}`;
    const hit = diffCache.get(filePath);
    if (hit && hit.sig === sig) return hit.text;
  } catch {
    diffCache.delete(filePath);
  }
  try {
    const text = execFileSync("git", ["diff", "--no-color", "-U3", "--", filePath], {
      cwd: process.cwd(),
      encoding: "utf8",
      timeout: 1500,
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
    if (sig) {
      if (diffCache.size >= MAX_DIFF_CACHE) {
        const firstKey = diffCache.keys().next().value;
        diffCache.delete(firstKey);
      }
      diffCache.set(filePath, { sig, text });
    }
    return text;
  } catch {
    return "";
  }
}

// Ink mounts the same React controller as the CLI. Only structured state goes to the webview.
export function desktopBridge() {
  const input = createInterface({ input: process.stdin });
  const emit = (message) =>
    process.stdout.write(JSON.stringify(message) + "\n");
  let lastLog, lastChanges, lastHistory;
  const bridge = {
    options: {
      stdin: new PassThrough(),
      stdout: new Writable({
        write(_, __, done) {
          done();
        },
      }),
      patchConsole: false,
      exitOnCtrlC: false,
    },
    publish(state, handle, dialog, menu) {
      const prompt = dialog || menu;
      if (prompt !== previous && (!dialog || dialog.key !== previous?.key)) {
        id++;
        consumed = false;
      }
      previous = prompt;
      bridge.handle = (m) => {
        if (m.type === "pick") return;
        if (m.type !== "answer") return handle(m);
        if (!prompt || consumed || m.id !== id) return;
        const v = m.value;
        if (
          v !== null &&
          (prompt.free
            ? typeof v !== "string" || !v.trim()
            : !Number.isInteger(v) || v < 0 || v >= (prompt.items?.length || 0))
        )
          return;
        consumed = true;
        if (dialog) dialog.finish(prompt.free && v !== null ? v.trim() : v);
        else handle({ type: "pick", value: v });
      };
      const question = prompt
        ? {
            id,
            ...approvalView(prompt, true),
            active: prompt.active,
            items: prompt.items,
            free: !!prompt.free,
            searchable: !!menu && !dialog,
          }
        : null;
      // Streaming text and voice levels should not resend all previous replies and diffs.
      const { log, changes, sentHistory, ...rest } = state;
      if (lastLog === log && lastChanges === changes && lastHistory === sentHistory) {
        emit({ type: "progress", ...rest, question });
      } else {
        lastLog = log;
        lastChanges = changes;
        lastHistory = sentHistory;
        emit({
          type: "state",
          ...rest,
          question,
          sentHistory,
          log: log.filter((x) => x.id !== 0),
          changes: changes.map(
            ({ path: filePath, status, added, removed, diff, before, task, verify }) => {
              let text = diff || liveDiff(filePath);
              if (isNotebookPath(filePath)) {
                try {
                  const abs = path.resolve(process.cwd(), filePath);
                  const after = fs.existsSync(abs) ? fs.readFileSync(abs, "utf8") : "";
                  const nbDiff = diffNotebookText(before ?? null, after);
                  if (nbDiff) text = nbDiff;
                } catch {}
              }
              let imageBefore;
              let imageAfter;
              if (/\.(png|svg)$/i.test(filePath)) {
                const mime = filePath.toLowerCase().endsWith(".svg")
                  ? "image/svg+xml"
                  : "image/png";
                try {
                  const abs = path.resolve(process.cwd(), filePath);
                  if (fs.existsSync(abs)) {
                    const buf = fs.readFileSync(abs);
                    if (buf.length <= 2 * 1024 * 1024)
                      imageAfter = `data:${mime};base64,${buf.toString("base64")}`;
                  }
                  if (mime === "image/svg+xml" && typeof before === "string") {
                    const buf = Buffer.from(before, "utf8");
                    if (buf.length <= 2 * 1024 * 1024)
                      imageBefore = `data:${mime};base64,${buf.toString("base64")}`;
                  }
                } catch {}
              }
              const secrets = scanDiffSecrets(text, filePath);
              return {
                reversible: before !== undefined,
                path: filePath,
                status,
                added,
                removed,
                task: task || undefined,
                verify: verify || undefined,
                secrets: secrets.length ? secrets : undefined,
                imageBefore,
                imageAfter,
                diff: text || undefined,
              };
            },
          ),
        });
      }
    },
    notice: (text) => emit({ type: "notice", text }),
    studio: (data) => emit({ type: "studio", data }),
    studioResult: (payload) => emit({ type: "studioResult", ...payload }),
    close: () => emit({ type: "close" }),
    toggleFiles: () => emit({ type: "toggleFiles" }),
    draft: (text) => emit({ type: "draft", text }),
  };
  let previous,
    id = 0,
    consumed = false;
  input.on("line", (line) => {
    try {
      bridge.handle?.(JSON.parse(line));
    } catch (error) {
      emit({ type: "error", text: error.message });
    }
  });
  input.on("close", () => {
    bridge.handle?.({ type: "shutdown" });
    setTimeout(() => process.exit(), 400).unref();
  });
  return bridge;
}

// Provider login and interactive Google sessions require their own controlling terminal.
// Only the CLI controller constructs the handoff. Never interpolate project paths into a shell.
export function openTerminal(request) {
  const payload = Buffer.from(
    JSON.stringify({ cwd: process.cwd(), request }),
  ).toString("base64url");
  const args = [
    process.execPath,
    process.argv[1],
    "--desktop-terminal",
    payload,
  ];
  const opts = { stdio: "ignore", timeout: 10000 };
  if (process.platform === "darwin") {
    const script = args
      .map((arg) => "'" + arg.replaceAll("'", "'\\''") + "'")
      .join(" ");
    execFileSync(
      "/usr/bin/osascript",
      [
        "-e",
        "on run argv",
        "-e",
        'tell application "Terminal" to do script (item 1 of argv)',
        "-e",
        'tell application "Terminal" to activate',
        "-e",
        "end run",
        script,
      ],
      opts,
    );
  } else if (process.platform === "win32") {
    const shell = path.join(
      process.env.SystemRoot,
      "System32",
      "WindowsPowerShell",
      "v1.0",
      "powershell.exe",
    );
    const command =
      "& " + args.map((arg) => "'" + arg.replaceAll("'", "''") + "'").join(" ");
    const encoded = Buffer.from(command, "utf16le").toString("base64");
    execFileSync(
      shell,
      [
        "-NoProfile",
        "-Command",
        "Start-Process powershell.exe -ArgumentList '-NoProfile -EncodedCommand " +
          encoded +
          "'",
      ],
      opts,
    );
  } else {
    const child = spawn("x-terminal-emulator", ["-e", ...args], {
      stdio: "ignore",
      detached: true,
    });
    return new Promise((resolve, reject) => {
      child.once("error", reject);
      child.once("spawn", () => {
        child.unref();
        resolve();
      });
    });
  }
}

// Keep projectless history in one store but use separate working directories.
export function localWorkspaces() {
  const legacy = process.cwd();
  const root = path.join(path.dirname(legacy), "Chat files");
  return (chat) => {
    if (!chat.folder && chat.turns.length) return process.chdir(legacy);
    chat.folder ??=
      new Date().toISOString().slice(0, 10) + "-" + crypto.randomUUID();
    if (!/^\d{4}-\d{2}-\d{2}-[a-f0-9-]{36}$/.test(chat.folder))
      throw Error("Invalid chat folder");
    const dir = path.join(root, chat.folder);
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    if (
      fs.lstatSync(dir).isSymbolicLink() ||
      fs.lstatSync(root).isSymbolicLink()
    )
      throw Error("Unexpected chat folder link");
    process.chdir(dir);
  };
}
export function revealChatFolder() {
  const app =
    process.platform === "darwin"
      ? "/usr/bin/open"
      : process.platform === "win32"
        ? path.join(process.env.SystemRoot, "explorer.exe")
        : "xdg-open";
  const child = spawn(app, [process.cwd()], {
    stdio: "ignore",
    detached: true,
  });
  return new Promise((resolve, reject) => {
    child.once("error", reject);
    child.once("spawn", () => {
      child.unref();
      resolve();
    });
  });
}
