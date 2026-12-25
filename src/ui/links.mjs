import {editorTarget} from "./editors.mjs";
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
  if (typeof label === "string") label = label.replace(/[\x00-\x1f\x7f]/g, "");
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

function webLink(url, label) {
  if (typeof url !== "string" || /[\x00-\x1f\x7f]/.test(url)) return label;
  try {
    const parsed = new URL(url);
    if (!["http:", "https:"].includes(parsed.protocol)) return label;
    const safeLabel = String(label || url).replace(/[\x00-\x1f\x7f]/g, "");
    return "\x1b]8;;" + parsed.href + "\x07" + safeLabel + "\x1b]8;;\x07";
  } catch {
    return label;
  }
}

function renderAsciiCharts(text) {
  return text.replace(/```(?:chart|json-chart)\r?\n([\s\S]*?)```/gi, (raw, body) => {
    try {
      const d = JSON.parse(body);
      if (!Array.isArray(d?.labels) || !Array.isArray(d?.values) || !d.labels.length || d.labels.length !== d.values.length)
        return raw;
      const vals = d.values.map(Number);
      if (vals.some((n) => !Number.isFinite(n))) return raw;
      const max = Math.max(1, ...vals.map((v) => Math.abs(v)));
      const head = d.title ? `[Chart: ${String(d.title)}]\n` : "[Chart]\n";
      const rows = d.labels.map((lbl, i) => {
        const w = Math.max(1, Math.round((Math.max(0, vals[i]) / max) * 20));
        return `  ${String(lbl).slice(0, 16).padEnd(16)} ${"█".repeat(w)} ${vals[i]}`;
      });
      return head + rows.join("\n");
    } catch {
      return raw;
    }
  });
}

export function linkMarkdown(text) {
  const withCharts = renderAsciiCharts(text);
  const withImages = withCharts.replace(
    /!\[([^\]\n]*)\]\(([^)\n]+)\)/g,
    (raw, alt, target) => {
      const cleanAlt = String(alt || "").replace(/[\x00-\x1f\x7f]/g, "").trim();
      if (/^data:image\//i.test(target))
        return "[Image: " + (cleanAlt || "preview") + "]";
      if (/^data:video\//i.test(target))
        return "[Video: " + (cleanAlt || "preview") + "]";
      if (/^https?:\/\//i.test(target))
        return webLink(target, cleanAlt || target);
      if (/^[a-z]+:\/\//i.test(target) && !target.startsWith("file:")) return raw;
      const file = existingFile(target);
      if (file) return fileLink(file, cleanAlt || path.basename(file));
      const fallback = cleanAlt || path.basename(target.split(/[?#]/)[0]) || "image";
      return fallback + " (file unavailable)";
    },
  );
  const withMd = withImages.replace(
    /\[([^\]\n]+)\]\(([^)\n]+)\)/g,
    (raw, label, target) => {
      if (/^data:video\//i.test(target))
        return "[Video: " + String(label || "preview").replace(/[\x00-\x1f\x7f]/g, "") + "]";
      if (/^data:image\//i.test(target))
        return "[Image: " + String(label || "preview").replace(/[\x00-\x1f\x7f]/g, "") + "]";
      if (/^https?:\/\//i.test(target)) return webLink(target, label);
      if (/^[a-z]+:\/\//i.test(target) && !target.startsWith("file:")) return raw;
      const file = existingFile(target);
      if (file) return fileLink(file, label);
      // Don't leave a broken file URI for terminal auto-linkers.
      return target.startsWith("file:") ||
        target.startsWith("/") ||
        /\.[a-z0-9]+(?:#L\d+|:\d+)?$/i.test(target)
        ? label + " (file unavailable)"
        : raw;
    },
  );
  return withMd.replace(/(^|[\s(])(https?:\/\/[^\s)>\]"']+)/g, (m, lead, url) =>
    lead + webLink(url, url),
  );
}

export async function openEditor(file, allowOutside = []) {
  const { execFile } = await import("node:child_process");
  const { promisify } = await import("node:util");
  const absolute = existingFile(file);
  if (!absolute)
    throw Error(
      file
        ? "File unavailable on disk: " + file
        : "Select an existing file in Ctrl+O or use /open PATH.",
    );
  const root = fs.realpathSync(process.cwd());
  const real = fs.realpathSync(absolute);
  const allowed = new Set(
    allowOutside
      .map((p) => {
        try {
          return fs.realpathSync(p);
        } catch {
          return "";
        }
      })
      .filter(Boolean),
  );
  if (real !== root && !real.startsWith(root + path.sep) && !allowed.has(real))
    throw Error("Refusing to open a file outside the current workspace: " + file);
  const editor =
    process.env.TRIA_IDE ||
    (process.env.VSCODE_GIT_ASKPASS_MAIN?.toLowerCase().includes("cursor")
      ? "cursor"
      : process.env.TERM_PROGRAM === "vscode"
        ? "code"
        : undefined);
  const target = editorTarget(editor) || (!editor ? editorTarget("code") : undefined);
  const launcherExt =
    /\.(?:command|terminal|app|action|sh|bash|zsh|fish|tool|workflow|scpt|applescript|webloc|inetloc|fileloc|pkg|dmg|mpkg|desktop|AppImage|run|html?|svg|xml|py|js|mjs|cjs|pl|rb|php|bat|cmd|ps1|vbs|wsf|exe|msi|scr|hta)$/i;
  if (!target && launcherExt.test(absolute))
    throw Error(
      "Refusing to launch executable or active file without an editor: " + absolute,
    );
  if (process.platform === "win32") {
    const bin = target;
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
  if (process.platform === "darwin" && (!target||target.endsWith(".app")))
    await promisify(execFile)(
      "open",
      target ? ["-a", target, absolute] : [absolute],
    );
  else
    await promisify(execFile)(target || "xdg-open", [
      absolute,
    ]);
}
