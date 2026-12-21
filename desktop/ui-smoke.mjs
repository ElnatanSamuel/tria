// The headless renderer talks to the real sample worker through a test-only channel.
import { chromium } from "playwright-core";
import { spawn } from "node:child_process";
import { createInterface } from "node:readline";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
process.chdir(fileURLToPath(new URL(".", import.meta.url)));
const browser = await chromium.launch({ channel: "chrome" });
const page = await browser.newPage({ viewport: { width: 1360, height: 850 } });
page.setDefaultTimeout(7000);
const errors = [];
page.on("pageerror", (e) => errors.push(e.message));
let worker;
const targets = [];
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "tria-ui-"));
fs.writeFileSync(
  path.join(dir, process.platform === "win32" ? "codex.exe" : "codex"),
  "",
  { mode: 0o700 },
);
try {
  await page.route("http://tria.test/**", (r) => {
    const file = new URL(r.request().url()).pathname;
    return r.fulfill({
      path: path.join("dist", file === "/" ? "index.html" : file),
    });
  });
  await page.exposeFunction("bridge", (cmd, args) => {
    if (cmd === "open_project") {
      targets.push(args.target);
      worker?.stdin.end();
      worker = spawn(
        process.execPath,
        [
          path.resolve("src-tauri/resources/engine/worker/main.mjs"),
          ...(args.target === "demo" ? ["--demo"] : []),
        ],
        {
          cwd: dir,
          env: {
            ...process.env,
            HOME: dir,
            USERPROFILE: dir,
            PATH: dir + path.delimiter + process.env.PATH,
          },
        },
      );
      createInterface({ input: worker.stdout }).on("line", (line) =>
        page
          .evaluate((data) => window.deliver(data), JSON.parse(line))
          .catch(() => {}),
      );
      return true;
    }
    if (cmd === "request")
      worker.stdin.write(JSON.stringify(args.message) + "\n");
  });
  await page.addInitScript(() => {
    let i = 0;
    window.__TAURI_INTERNALS__ = {
      invoke: window.bridge,
      transformCallback: (cb) => {
        i = 0;
        window.deliver = (message) => cb({ index: i++, message });
        return 1;
      },
    };
  });
  await page.goto("http://tria.test/");
  const click = (name) =>
    page.getByRole("button", { name, exact: true }).first().click();
  if (process.env.SCREENSHOT)
    await page.screenshot({ path: "out/welcome.png" });
  await click("Collapse sidebar");
  for (const name of [
    "Expand sidebar",
    "New chat",
    "Search",
    "Workflows",
    "Agents",
    "Open folder",
    "Settings",
  ])
    await page.getByTitle(name, { exact: true }).first().waitFor();
  if (process.env.SCREENSHOT) await page.screenshot({ path: "out/rail.png" });
  await click("Workflows");
  await page.getByText("Create workflow…").waitFor();
  assert.deepEqual(targets, ["chat"]);
  await page.keyboard.press("Escape");
  await page.locator("dialog").waitFor({ state: "detached" });
  await click("Expand sidebar");
  await page.reload();
  await click("Try demo");
  await click("Run demo");
  await click("Approve plan");
  await page.getByText("Apply once", { exact: true }).waitFor();
  if (process.env.SCREENSHOT)
    await page.screenshot({ path: process.env.SCREENSHOT });
  await click("Apply once");
  await page.getByText(/Verified that the sample/).waitFor();
  if (process.env.SCREENSHOT) await page.screenshot({ path: "out/chat.png" });
  await page
    .getByRole("button", { name: "Stop" })
    .waitFor({ state: "detached" });
  await click("Settings");
  const filter = page.getByPlaceholder("Filter options…");
  await filter.fill("improve");
  await filter.press("Enter");
  await page.getByText(/Prompt improvement · experimental · off/).waitFor();
  await click("Off");
  await page.getByText("Settings saved").waitFor();
  await click("Workflows");
  await click("Create workflow…");
  await page.getByText("Blank workflow").waitFor();
  await page.keyboard.press("Escape");
  await page.locator("dialog").waitFor({ state: "detached" });
  const input = page.locator(".composer textarea");
  await input.fill("/mc");
  await page.locator(".matches").getByText("/mcp").waitFor();
  await input.fill("/mode plan");
  await input.press("Enter");
  await page
    .locator(".composer button")
    .filter({ hasText: /^plan$/i })
    .waitFor();
  assert.deepEqual(targets, ["chat", "demo", "chat"]);
  assert.deepEqual(errors, []);
  console.log("Desktop demo passed");
} catch (e) {
  console.error(await page.locator("body").innerText(), errors);
  throw e;
} finally {
  worker?.stdin.end();
  await browser.close();
  fs.rmSync(dir, { recursive: true, force: true });
}
