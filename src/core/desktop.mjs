import path from "node:path";
import { execFileSync } from "node:child_process";
export const powershell = path.join(
  process.env.SystemRoot || "C:\\Windows",
  "System32",
  "WindowsPowerShell",
  "v1.0",
  "powershell.exe",
);
export const psArgs = (script) => [
  "-NoProfile",
  "-NonInteractive",
  "-STA",
  "-Command",
  "$ErrorActionPreference='Stop'; [Console]::OutputEncoding=[System.Text.UTF8Encoding]::new($false); " +
    script,
];
const options = {
  timeout: 4000,
  windowsHide: true,
  maxBuffer: 32 * 1024 * 1024,
  stdio: ["ignore", "pipe", "ignore"],
};
function clipboard(type) {
  if (process.platform === "win32") {
    const script =
      type === "image"
        ? "Add-Type -AssemblyName System.Windows.Forms; $image=[Windows.Forms.Clipboard]::GetImage(); if(!$image){exit 1}; $stream=[IO.MemoryStream]::new(); $image.Save($stream,[Drawing.Imaging.ImageFormat]::Png); $stream.WriteTo([Console]::OpenStandardOutput())"
        : "Add-Type -AssemblyName System.Windows.Forms; [Console]::Write([Windows.Forms.Clipboard]::GetText())";
    return execFileSync(powershell, psArgs(script), options);
  }
  const mime = type === "image" ? "image/png" : "text";
  for (const [cmd, ...args] of [
    ["wl-paste", "--no-newline", "--type", mime],
    [
      "xclip",
      "-selection",
      "clipboard",
      "-o",
      "-target",
      type === "image" ? mime : "UTF8_STRING",
    ],
  ]) {
    try {
      return execFileSync(cmd, args, options);
    } catch {}
  }
  throw Error("Clipboard unavailable. Use /attach with a file path.");
}
export function desktopPaste(allowText, read = clipboard) {
  try {
    const image = read("image");
    if (image.subarray(0, 8).equals(Buffer.from("89504e470d0a1a0a", "hex")))
      return image;
  } catch {}
  if (allowText) {
    try {
      const text = read("text").toString("utf8");
      if (text) return text;
    } catch {}
  }
  throw Error("Copy an image first or use /attach with a file path.");
}
export function desktopText() {
  try {
    return clipboard("text").toString("utf8");
  } catch {
    return "";
  }
}
export function desktopFile() {
  const opts = {
    encoding: "utf8",
    windowsHide: true,
    stdio: ["ignore", "pipe", "ignore"],
  };
  if (process.platform === "win32")
    return execFileSync(
      powershell,
      psArgs(
        "Add-Type -AssemblyName System.Windows.Forms; $d=New-Object Windows.Forms.OpenFileDialog; if($d.ShowDialog() -eq 'OK'){[Console]::Write($d.FileName)}",
      ),
      opts,
    );
  for (const [bin, ...args] of [
    ["zenity", "--file-selection"],
    ["kdialog", "--getopenfilename"],
  ]) {
    try {
      return execFileSync(bin, args, opts).trim();
    } catch (e) {
      if (e.status === 1) return "";
    }
  }
  throw Error("Choose a file by path.");
}
