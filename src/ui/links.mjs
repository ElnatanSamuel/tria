import path from "node:path";
import { fileURLToPath } from "node:url";
import { pathToFileURL } from "node:url";
import fs from "node:fs";

export function fileLink(file, label) {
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
  const end = "\x1b" + String.fromCharCode(92);
  return "\x1b]8;;" + target + end + label + "\x1b]8;;" + end;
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
    try {
      const file = target.startsWith("file:")
        ? fileURLToPath(target)
        : decodeURIComponent(target);
      if (!fs.statSync(file, { throwIfNoEntry: false })?.isFile()) return raw;
      return fileLink(file, label);
    } catch {
      return raw;
    }
  });
}

export async function openEditor(file) {
  const { execFile } = await import("node:child_process");
  const { promisify } = await import("node:util");
  if (!file || !fs.statSync(file, { throwIfNoEntry: false })?.isFile())
    throw Error("Select an existing file in Ctrl+O or use /open PATH.");
  const absolute = path.resolve(file);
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
  if (process.platform === "darwin")
    await promisify(execFile)(
      "open",
      target ? ["-a", target, absolute] : [absolute],
    );
  else await promisify(execFile)(app ? editor : "xdg-open", [absolute]);
}
