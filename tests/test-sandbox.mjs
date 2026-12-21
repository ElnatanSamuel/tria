// Load before provider modules. Node runs each test file in a separate process.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const original = process.cwd();
const home = fs.mkdtempSync(path.join(os.tmpdir(), "tria-fixture-"));
process.on("exit", () => {
  process.chdir(original);
  fs.rmSync(home, { recursive: true, force: true });
});
for (const name of Object.keys(process.env)) {
  if (/^(ANTHROPIC_|CLAUDE_|CODEX_|GEMINI_|GOOGLE_|OPENAI_|TRIA_)/.test(name))
    delete process.env[name];
}
process.env.HOME = home;
if(process.platform==="win32")process.env.USERPROFILE=home;
process.env.XDG_CONFIG_HOME = path.join(home, ".config");
process.chdir(home);
