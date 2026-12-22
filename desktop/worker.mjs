import fs from "node:fs";
import os from "node:os";
import path from "node:path";
process.umask(0o077);
// Finder and desktop launchers typically provide a smaller PATH than a shell.
const dirs = (process.env.PATH || "")
  .split(path.delimiter)
  .filter((dir) => path.isAbsolute(dir));
const extras =
  process.platform === "win32"
    ? [path.join(process.env.APPDATA || os.homedir(), "npm")]
    : [
        path.join(os.homedir(), ".local/bin"),
        "/opt/homebrew/bin",
        "/usr/local/bin",
        "/usr/bin",
        "/bin",
        path.join(os.homedir(), ".cargo/bin"),
        path.join(os.homedir(), ".npm-global/bin"),
        ...(process.platform === "darwin"
          ? [
              "/Applications/Codex.app/Contents/Resources",
              "/Applications/Codex.app/Contents/Resources/codex-cli/CodexCLI.app/Contents/MacOS",
              "/Applications/ChatGPT.app/Contents/Resources/codex-cli/CodexCLI.app/Contents/MacOS",
            ]
          : []),
      ];
process.env.PATH = [...new Set([...dirs, ...extras])].join(path.delimiter);
if (process.argv[2] === "--demo") await import("./demo.mjs");
else {
  if (process.argv[2] === "--desktop-terminal") {
    process.chdir(JSON.parse(Buffer.from(process.argv[3], "base64url")).cwd);
  } else process.argv[2] = "--desktop-worker";
  delete process.env.DEV;
  const packaged = new URL("../../dist/ui/tria.mjs", import.meta.url);
  await import(
    fs.existsSync(packaged)
      ? packaged.href
      : new URL("../dist/ui/tria.mjs", import.meta.url).href
  );
}
