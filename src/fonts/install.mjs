import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { randomUUID } from "node:crypto";
import { spawnSync } from "node:child_process";
import jsonc from "jsonc-parser";

const key = "terminal.integrated.fontFamily";
const font = "NotoSerifEthiopic-VF.ttf";
export function settingsWithFonts(source, mac) {
  const errors = [];
  const settings = jsonc.parse(source, errors, { allowTrailingComma: true });
  if (
    errors.length ||
    !settings ||
    typeof settings !== "object" ||
    Array.isArray(settings)
  )
    throw Error("VS Code settings have invalid JSONC. Leaving them unchanged.");
  const original =
    settings[key] ||
    settings["editor.fontFamily"] ||
    (mac ? "Menlo, Monaco, 'Courier New', monospace" : "monospace");
  if (typeof original !== "string")
    throw Error("Unexpected VS Code font setting.");
  const fonts = original.split(",").map((f) => f.trim());
  const names = fonts.map((f) => f.replace(/['"]/g, "").toLowerCase());
  const missing = ["Nyala", "'Noto Serif Ethiopic'"].filter(
    (f) => !names.includes(f.replace(/'/g, "").toLowerCase()),
  );
  if (!missing.length) return source;
  const index = names.indexOf("monospace");
  if (index === 0) fonts.unshift(mac ? "Menlo" : "DejaVu Sans Mono");
  const generic = fonts.indexOf("monospace");
  fonts.splice(generic < 0 ? fonts.length : generic, 0, ...missing);
  return jsonc.applyEdits(
    source,
    jsonc.modify(source, [key], fonts.join(", "), {
      formattingOptions: {
        insertSpaces: true,
        tabSize: 2,
        eol: source.includes("\r\n") ? "\r\n" : "\n",
      },
    }),
  );
}

export function installFonts(home = os.homedir(), platform = process.platform) {
  const mac = platform === "darwin";
  const win = platform === "win32";
  if (!mac && !win && platform !== "linux") return;
  const dir = win
    ? path.join(process.env.LOCALAPPDATA, "Microsoft", "Windows", "Fonts")
    : mac
      ? path.join(home, "Library/Fonts")
      : path.join(
          process.env.XDG_DATA_HOME || path.join(home, ".local/share"),
          "fonts",
        );
  fs.mkdirSync(dir, { recursive: true });
  const dest = path.join(dir, font);
  if (!fs.existsSync(dest)) {
    fs.copyFileSync(
      new URL(font, import.meta.url),
      dest,
      fs.constants.COPYFILE_EXCL,
    );
    if (!mac && !win) spawnSync("fc-cache", [dir], { timeout: 10000 });
  }
  if (win) {
    const reg = path.join(process.env.SystemRoot, "System32", "reg.exe");
    const key = "HKCU\\Software\\Microsoft\\Windows NT\\CurrentVersion\\Fonts";
    const name = "Noto Serif Ethiopic (TrueType)";
    const opts = { timeout: 5000, windowsHide: true, stdio: "ignore" };
    if (
      spawnSync(reg, ["query", key, "/v", name], opts).status !== 0 &&
      spawnSync(reg, ["add", key, "/v", name, "/t", "REG_SZ", "/d", dest], opts)
        .status !== 0
    )
      throw Error("Unable to register the user font.");
  }
  const config = win
    ? process.env.APPDATA
    : mac
      ? path.join(home, "Library/Application Support")
      : process.env.XDG_CONFIG_HOME || path.join(home, ".config");
  const user = path.join(config, "Code/User");
  if (!fs.existsSync(user)) return;
  const file = path.join(user, "settings.json");
  const stat = fs.lstatSync(file, { throwIfNoEntry: false });
  if (stat && !stat.isFile())
    throw Error("Skipping linked or non-file VS Code settings.");
  const source = stat ? fs.readFileSync(file, "utf8") : "{}\n";
  const next = settingsWithFonts(source, mac);
  if (next === source) return;
  const tmp = file + "." + randomUUID();
  try {
    fs.writeFileSync(tmp, next, { flag: "wx", mode: stat?.mode ?? 0o600 });
    if (stat ? fs.readFileSync(file, "utf8") !== source : fs.existsSync(file))
      throw Error("VS Code settings changed during installation.");
    fs.renameSync(tmp, file);
  } finally {
    fs.rmSync(tmp, { force: true });
  }
  return true;
}
if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url)
  if (installFonts()) console.log("Added Ethiopic font fallbacks to VS Code user settings. Reopen terminals to apply.");
