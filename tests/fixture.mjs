import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { execFileSync } from "node:child_process";

let wrapper;
export function fixtureProgram(file, script) {
  if (process.platform === "win32") {
    if (!wrapper) {
      wrapper = path.resolve("fixture-wrapper.exe");
      execFileSync(
        path.join(
          process.env.SystemRoot,
          "Microsoft.NET",
          "Framework64",
          "v4.0.30319",
          "csc.exe",
        ),
        [
          "/nologo",
          "/out:" + wrapper,
          fileURLToPath(new URL("./Fixture.cs", import.meta.url)),
        ],
      );
    }
    const exe = file + ".exe";
    if (!fs.existsSync(exe)) fs.copyFileSync(wrapper, exe);
    fs.writeFileSync(exe + ".cjs", script);
    return exe;
  }
  fs.writeFileSync(
    file,
    script.startsWith("#!") ? script : "#!/usr/bin/env node\n" + script,
    { mode: 0o700 },
  );
  return file;
}
