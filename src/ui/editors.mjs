import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { resolveTool } from "../core/process.mjs";

const apps = {
  code: "Visual Studio Code",
  cursor: "Cursor",
  zed: "Zed",
  idea: "IntelliJ IDEA",
  webstorm: "WebStorm",
  xcode: "Xcode",
  antigravity: "Antigravity IDE",
};
export function editorTarget(id) {
  if (!Object.hasOwn(apps, id)) return;
  if (process.platform === "darwin") {
    for (const base of [
      "/Applications",
      path.join(os.homedir(), "Applications"),
    ]) {
      const dir = path.join(base, apps[id] + ".app");
      if (
        fs.existsSync(path.join(dir, "Contents", "Info.plist")) &&
        fs.existsSync(path.join(dir, "Contents", "MacOS"))
      )
        return dir;
    }
  }
  if (process.platform === "win32" && ["code", "cursor"].includes(id)) {
    const folder = id === "code" ? "Microsoft VS Code" : "Cursor";
    const exe = id === "code" ? "Code.exe" : "Cursor.exe";
    for (const base of [
      process.env.LOCALAPPDATA &&
        path.join(process.env.LOCALAPPDATA, "Programs"),
      process.env.ProgramFiles,
    ]) {
      if (base && fs.existsSync(path.join(base, folder, exe)))
        return path.join(base, folder, exe);
    }
  }
  if (id !== "xcode" && id !== "antigravity") return resolveTool(id)?.[0];
}
export function detectEditors() {
  return [
    "auto",
    "system",
    ...Object.keys(apps).filter((id) => editorTarget(id)),
  ];
}
