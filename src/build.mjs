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
