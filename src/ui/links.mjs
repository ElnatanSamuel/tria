import { resolveTool } from "../core/process.mjs";
import path from "node:path";
import os from "node:os";
import { fileURLToPath } from "node:url";
import { pathToFileURL } from "node:url";
import fs from "node:fs";
import { policy } from "../core/project.mjs";

// Providers return paths, file URLs and editor locations such as foo.ts:4:2.
export function existingFile(value) {
  if (typeof value !== "string" || !value || /[\x00-\x1f\x7f]/.test(value))
    return;
  try {
    let file = value;
    if (file.startsWith("file:")) file = fileURLToPath(file);
    else if (file.startsWith("~/"))
      file = path.join(os.homedir(), file.slice(2));
    const candidates = [file];
    if (file.includes("%")) {
      try {
        candidates.push(decodeURIComponent(file));
      } catch {}
    }
    for (const candidate of candidates) {
      for (const name of new Set([
        candidate,
        candidate.replace(/(?:#L\d+(?:C\d+)?(?:-L?\d+)?|:\d+(?::\d+)?)$/, ""),
      ])) {
        if (name && fs.statSync(name, { throwIfNoEntry: false })?.isFile()) {
          const resolved = path.resolve(name);
          const real = fs.realpathSync(resolved);
          const { blocked } = policy();
          if (!blocked(resolved) && !blocked(real)) return resolved;
        }
      }
    }
  } catch {}
}

export function fileLink(file, label) {
  file = existingFile(file);
  if (!file || !label || /[\x00-\x1f\x7f]/.test(file)) return label;
  const url = pathToFileURL(file);
  const editor = (
    process.env.TRIA_IDE ||
    (process.env.VSCODE_GIT_ASKPASS_MAIN?.toLowerCase().includes("cursor")
      ? "cursor"
      : "") ||
    process.env.TERM_PROGRAM ||
    ""
  ).toLowerCase();
  const scheme = editor.includes("cursor")
    ? "cursor"
    : editor.includes("zed")
      ? "zed"
      : editor.includes("vscode") ||
          editor === "code" ||
          (!process.env.TRIA_IDE &&
            fs.existsSync("/Applications/Visual Studio Code.app"))
        ? "vscode"
        : "";
  const target = ["idea", "webstorm"].includes(editor)
    ? editor + "://open?file=" + encodeURIComponent(path.resolve(file))
    : scheme
      ? scheme + "://file" + url.pathname
      : url.href;
  // Ink and wrap-ansi recognize BEL-terminated OSC 8 links as zero-width.
  // An ESC + backslash terminator leaks URI cells into the adjacent pane.
  const end = "\x07";
  return "\x1b]8;;" + target + end + label + "\x1b]8;;" + end;
}

// Apply both styles after wrapping so each line closes its own color and
// underline, even when a long filename spans multiple terminal rows.
export function styleLinks(row) {
  return row.replace(
    /(\x1b\]8;;[^\x07]+\x07)([^\x07]*?)(\x1b\]8;;\x07)/g,
    "$1\x1b[96m\x1b[4m$2\x1b[24m\x1b[39m$3",
  );
}

export function activityDetail(step, safe) {
  const label = safe(step.detail || "");
  return /^(Reading file|Editing file|File changed)$/.test(step.title)
    ? fileLink(step.detail, label)
    : label;
}

export function userMessage(entry, safe) {
  const links = entry.attachments?.map((file) =>
    fileLink(file, safe(path.basename(file))),
  );
  return safe(entry.body) + (links?.length ? " · " + links.join(", ") : "");
}

export function linkMarkdown(text) {
  return text.replace(/\[([^\]\n]+)\]\(([^)\n]+)\)/g, (raw, label, target) => {
    if (/^[a-z]+:\/\//i.test(target) && !target.startsWith("file:")) return raw;
    const file = existingFile(target);
    if (file) return fileLink(file, label);
    // Don't leave a broken file URI for terminal auto-linkers.
    return target.startsWith("file:") ||
      target.startsWith("/") ||
      /\.[a-z0-9]+(?:#L\d+|:\d+)?$/i.test(target)
      ? label + " (file unavailable)"
      : raw;
  });
}

export async function openEditor(file) {
  const { execFile } = await import("node:child_process");
  const { promisify } = await import("node:util");
  const absolute = existingFile(file);
  if (!absolute)
    throw Error(
      file
        ? "File unavailable on disk: " + file
        : "Select an existing file in Ctrl+O or use /open PATH.",
    );
  const editor =
    process.env.TRIA_IDE ||
    (process.env.VSCODE_GIT_ASKPASS_MAIN?.toLowerCase().includes("cursor")
      ? "cursor"
      : process.env.TERM_PROGRAM === "vscode"
        ? "code"
        : undefined);
  const app = {
    code: "Visual Studio Code",
    cursor: "Cursor",
    zed: "Zed",
    idea: "IntelliJ IDEA",
    webstorm: "WebStorm",
    xcode: "Xcode",
  }[editor];
  const auto =
    !editor && fs.existsSync("/Applications/Visual Studio Code.app")
      ? "Visual Studio Code"
      : null;
  const target = app || auto;
  const launcherExt =
    /\.(?:command|terminal|app|action|sh|bash|zsh|fish|tool|workflow|scpt|applescript|webloc|inetloc|fileloc|pkg|dmg|mpkg|desktop|AppImage|run)$/i;
  if (!target && launcherExt.test(absolute))
    throw Error(
      "Refusing to launch executable file without an editor: " + absolute,
    );
  if (process.platform === "win32") {
    let bin = app && editor !== "xcode" && resolveTool(editor)?.[0];
    if (!bin && ["code", "cursor"].includes(editor)) {
      const exe = editor === "code" ? "Code.exe" : "Cursor.exe";
      const folder = editor === "code" ? "Microsoft VS Code" : "Cursor";
      const dirs = [
        path.join(process.env.LOCALAPPDATA, "Programs", folder),
        path.join(process.env.ProgramFiles, folder),
        ...(process.env.PATH || "")
          .split(";")
          .filter(
            (d) =>
              path.isAbsolute(d) && path.basename(d).toLowerCase() === "bin",
          )
          .map((d) => path.dirname(d)),
      ];
      bin = dirs.map((d) => path.join(d, exe)).find((f) => fs.existsSync(f));
    }
    const { spawn } = await import("node:child_process");
    const child = spawn(
      bin || path.join(process.env.SystemRoot, "System32", "notepad.exe"),
      [absolute],
      { detached: true, stdio: "ignore" },
    );
    await new Promise((resolve, reject) => {
      child.once("error", reject);
      child.once("spawn", resolve);
    });
    child.unref();
    return;
  }
  if (process.platform === "darwin")
    await promisify(execFile)(
      "open",
      target ? ["-a", target, absolute] : [absolute],
    );
  else
    await promisify(execFile)(app && editor !== "xcode" ? editor : "xdg-open", [
      absolute,
    ]);
}
