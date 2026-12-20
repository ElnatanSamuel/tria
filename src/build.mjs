import path from "node:path";
import fs from "node:fs";
import { spawnSync } from "node:child_process";
import { build } from "esbuild";
import { fileURLToPath } from "node:url";

process.chdir(fileURLToPath(new URL("../", import.meta.url)));
fs.rmSync("dist", { recursive: true, force: true });
for (const sub of ["ui", "agents", "core"]) {
  fs.mkdirSync("dist/" + sub, { recursive: true });
  for (const file of fs.readdirSync("src/" + sub)) {
    if (file.endsWith(".mjs"))
      fs.copyFileSync("src/" + sub + "/" + file, "dist/" + sub + "/" + file);
  }
}
await build({
  entryPoints: fs
    .readdirSync("src/ui")
    .filter((f) => f.endsWith(".jsx"))
    .map((f) => "src/ui/" + f),
  outdir: "dist/ui",
  outExtension: { ".js": ".mjs" },
  platform: "node",
  format: "esm",
});
if (
  process.platform === "darwin" &&
  spawnSync("sh", ["src/voice/build.sh"], { stdio: "inherit" }).status !== 0
)
  console.warn("Dictation unavailable. Check Swift build output.");

if (process.platform === "linux" || process.platform === "win32") {
  const windows = process.platform === "win32";
  const compiler = windows
    ? process.env.SystemRoot +
      "\\Microsoft.NET\\Framework64\\v4.0.30319\\csc.exe"
    : "cc";
  const args = windows
    ? [
        "/nologo",
        "/out:" + path.resolve("dist", "tria-guard.exe"),
        path.resolve("src", "guard", "AppContainer.cs"),
      ]
    : ["-O2", "-Wall", "-o", "dist/tria-guard", "src/guard/landlock.c"];
  const result = spawnSync(compiler, args, { stdio: "inherit" });
  if (result.error || result.status !== 0)
    throw Error(
      "Cannot build the read-only guard. Install " +
        (windows
          ? "the .NET Framework 4 compiler"
          : "a C compiler and Linux kernel headers with Landlock support") +
        ".",
    );
}
