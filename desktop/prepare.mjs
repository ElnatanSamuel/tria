import { build } from "esbuild";
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
const host = execFileSync("rustc", ["-vV"], { encoding: "utf8" }).match(
  /host: (.+)/,
)[1];
const bin = "src-tauri/binaries";
const resources = "src-tauri/resources";
fs.mkdirSync(bin, { recursive: true });
fs.mkdirSync(resources + "/engine/worker", { recursive: true });
const exe = process.platform === "win32" ? ".exe" : "";
const runtime = path.resolve("node_modules/node/bin/node" + exe);
fs.copyFileSync(runtime, bin + "/tria-node-" + host + exe);
const native = path.resolve("../dist/tria-guard" + exe);
if (process.platform !== "darwin") {
  if (!fs.existsSync(native))
    throw Error("Run npm run build at repository root first");
  fs.mkdirSync(resources + "/dist", { recursive: true });
  fs.copyFileSync(native, resources + "/dist/tria-guard" + exe);
}
await build({
  entryPoints: ["worker.mjs"],
  bundle: true,
  platform: "node",
  target: "node22",
  format: "esm",
  outfile: resources + "/engine/worker/main.mjs",
  banner: {
    js: 'import {createRequire} from "node:module";const require=createRequire(import.meta.url);',
  },
});
await build({
  plugins: [
    {
      name: "no-devtools",
      setup(b) {
        b.onResolve({ filter: /\/devtools\.js$/ }, () => ({
          path: "devtools",
          namespace: "stub",
        }));
        b.onLoad({ filter: /.*/, namespace: "stub" }, () => ({
          contents: "export default {}",
        }));
      },
    },
  ],
  entryPoints: ["../dist/ui/tria.mjs"],
  bundle: true,
  platform: "node",
  target: "node22",
  format: "esm",
  outfile: resources + "/dist/ui/tria.mjs",
  banner: {
    js: 'import {createRequire} from "node:module";const require=createRequire(import.meta.url);',
  },
});
for (const dir of ["dist/Tria Dictation.app"])
  if (fs.existsSync("../" + dir))
    fs.cpSync("../" + dir, resources + "/" + dir, { recursive: true });
for (const file of ["NotoSerifEthiopic-VF.ttf", "OFL.txt"])
  fs.copyFileSync("../src/fonts/" + file, resources + "/dist/ui/" + file);
