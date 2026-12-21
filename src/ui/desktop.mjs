import { PassThrough, Writable } from "node:stream";
import { createInterface } from "node:readline";
import { approvalView } from "./approval.mjs";

// Ink mounts the same React controller as the CLI. Only structured state goes to the webview.
export function desktopBridge() {
  const input = createInterface({ input: process.stdin });
  const emit = (message) =>
    process.stdout.write(JSON.stringify(message) + "\n");
  let lastLog, lastChanges;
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
            items: prompt.items,
            free: !!prompt.free,
            searchable: !!menu && !dialog,
          }
        : null;
      // Streaming text and voice levels should not resend all previous replies and diffs.
      const { log, changes, ...rest } = state;
      if (lastLog === log && lastChanges === changes) {
        emit({ type: "progress", ...rest, question });
      } else {
        lastLog = log;
        lastChanges = changes;
        emit({
          type: "state",
          ...rest,
          question,
          log: log.filter((x) => x.id !== 0),
          changes: changes.map(({ path, status, added, removed, diff }) => ({
            path,
            status,
            added,
            removed,
            diff,
          })),
        });
      }
    },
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

import { execFileSync, spawn } from "node:child_process";
import path from "node:path";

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
