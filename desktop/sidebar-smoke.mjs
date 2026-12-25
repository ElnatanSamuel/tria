// Exercise sidebar navigation and persistence using real workers with disposable history.
import { chromium } from "playwright-core";
import { fixtureProgram } from "../tests/fixture.mjs";
import { spawn } from "node:child_process";
import { createInterface } from "node:readline";
import { createHash } from "node:crypto";
import assert from "node:assert/strict";
import path from "node:path";
import fs from "node:fs";
import os from "node:os";
import { fileURLToPath } from "node:url";
process.chdir(fileURLToPath(new URL(".", import.meta.url)));
const dir = fs.realpathSync(
  fs.mkdtempSync(path.join(os.tmpdir(), "tria-sidebar-")),
);
const local = path.join(dir, "Local chats"),
  project = path.join(dir, "Example");
const store = (cwd) =>
  path.join(
    dir,
    ".tria-cli",
    createHash("sha256").update(cwd).digest("hex") + ".json",
  );
const seed = (cwd, ...titles) => {
  fs.mkdirSync(cwd);
  fs.writeFileSync(
    store(cwd),
    JSON.stringify({
      lastAgent: "codex",
      sessions: titles.map((name) => ({
        name,
        turns: [
          {
            q: name,
            text: "Reply " + name,
            role: "chat",
            a: name === "One" ? "claude" : "codex",
            model: name === "One" ? "sonnet" : "astra",
          },
        ],
      })),
    }),
  );
};
fs.mkdirSync(path.join(dir, ".tria-cli"));
seed(local, "Recent conversation");
seed(project, "One", "Two");
for (const id of ["codex", "agy", "claude", "gemini", "rtk"])
  fixtureProgram(path.join(dir, id), "process.exit(1)");
fixtureProgram(
  path.join(dir, "codex"),
  `
if (!process.argv.includes("app-server")) process.exit(1);
const send = x => console.log(JSON.stringify(x));
require("node:readline").createInterface({input:process.stdin}).on("line", line => {
  const x = JSON.parse(line);
  if(x.method === "initialize") send({id:x.id,result:{}});
  if(x.method === "thread/start") send({id:x.id,result:{thread:{id:"test"},sandbox:{type:"readOnly"}}});
  if(x.id===66 && x.result?.answers?.name?.answers?.[0]==="Ada"){
    send({method:"item/completed",params:{item:{type:"agentMessage",text:"First completed"}}});
    send({method:"turn/completed",params:{turn:{status:"completed"}}});
  }
  if(x.method === "turn/start") {
    const second = JSON.stringify(x).includes("Parallel prompt");
    send({method:"item/agentMessage/delta",params:{delta:"Still running"}});
    if(second)require("node:fs").writeFileSync("second-started","");
    const timer = setInterval(() => {
      if(!require("node:fs").existsSync(second ? "finish-task" : "ask-task")) return;
      clearInterval(timer);
      if (!second) return send({id:66,method:"item/tool/requestUserInput",params:{questions:[{id:"name",question:"Your name?"}]}});
      send({method:"item/completed",params:{item:{type:"agentMessage",text:"Work completed"}}});
      send({method:"turn/completed",params:{turn:{status:"completed"}}});
    },50);
  }
});`,
);
const browser = await chromium.launch({ channel: "chrome" });
const page = await browser.newPage();
page.setDefaultTimeout(8000);
const workers = new Map();
let alerts = 0;
let worker,
  sidebar = {};
try {
  await page.route("http://tria.test/**", (route) => {
    const name = new URL(route.request().url()).pathname;
    return route.fulfill({
      path: path.join("dist", name === "/" ? "index.html" : name),
    });
  });
  page.on("pageerror", (e) => console.error(e.message));
  await page.addInitScript(() => {
    const callbacks = new Map();
    window.deliver = (id, value) => callbacks.get(id)?.(value);
    window.__TAURI_INTERNALS__ = {
      invoke: (cmd, args) =>
        window.bridge(
          cmd,
          cmd === "open_project" ? { ...args, events: args.events.id } : args,
        ),
      transformCallback(cb) {
        const id = callbacks.size + 1;
        let index = 0;
        callbacks.set(id, (message) => cb({ index: index++, message }));
        return id;
      },
    };
  });
  await page.exposeFunction("bridge", async (cmd, args) => {
    if (cmd === "load_sidebar") return sidebar;
    if (cmd === "save_sidebar") {
      sidebar = args.data;
      return;
    }
    if (cmd === "request") {
      workers.get(args.worker).stdin.write(JSON.stringify(args.message) + "\n");
      return;
    }
    if (cmd === "task_attention") {
      alerts++;
      return;
    }
    if (cmd === "close_worker") {
      workers.get(args.worker)?.stdin.end();
      workers.delete(args.worker);
      return;
    }
    if (cmd !== "open_project") return;
    const chat = args.target === "chat",
      cwd = chat ? local : project;

    const proc = (worker = spawn(
      process.env.TRIA_NODE || process.execPath,
      [
        process.env.TRIA_WORKER ||
          path.resolve("src-tauri/resources/engine/worker/main.mjs"),
        "--desktop-worker",
        ...(chat ? ["--local-chat"] : []),
      ],
      {
        cwd,
        env: {
          HOME: dir,
          USERPROFILE: dir,
          PATH: dir + path.delimiter + process.env.PATH,
        },
        stdio: ["pipe", "pipe", "inherit"],
      },
    ));
    workers.set(args.events, proc);
    const emit = (message) =>
      page.evaluate(
        ([id, data]) => window.deliver(id, data),
        [args.events, message],
      );
    if (!chat) await emit({ type: "projectPath", path: cwd, name: "Example" });
    createInterface({ input: proc.stdout }).on("line", (line) => {
      if (workers.get(args.events) === proc)
        void emit(JSON.parse(line)).catch(() => {});
    });
    return true;
  });
  const row = (name) => page.locator(".sb-chat").filter({ hasText: name });
  const projectRow = page
    .locator(".sb-proj-row")
    .filter({ hasText: "Example" });
  const remove = async (el) => {
    await el.click({ button: "right" });
    await page.locator(".sb-menu .danger").click();
    await el.waitFor({ state: "detached" });
  };
  await page.goto("http://tria.test/");
  await row("Recent conversation").waitFor();
  const field = page.getByRole("textbox", { name: "Message" });
  await field.fill("/");
  const commands = await page.locator(".matches button span").allTextContents();
  for (const hidden of [
    "/agent",
    "/agents",
    "/mcp",
    "/usage",
    "/models",
    "/permissions",
    "/rtk",
    "/editor",
    "/auth",
  ])
    assert.ok(!commands.includes(hidden));
  assert.ok(commands.includes("/workflow") && commands.includes("/checkpoint"));
  await field.fill("/agen");
  assert.equal(await page.locator(".matches").count(), 0);
  await field.fill("/mc");
  assert.equal(await page.locator(".matches").count(), 0);
  await field.fill("/wor");
  await field.press("Enter");
  assert.equal(await field.inputValue(), "/workflow ");
  await field.pressSequentially("audit this");
  assert.equal(await field.inputValue(), "/workflow audit this");
  const colored = page.locator(".command-mirror span");
  assert.equal(await colored.innerText(), "/workflow");
  assert.ok(
    await colored.evaluate(
      (el) =>
        getComputedStyle(el).color !== getComputedStyle(el.parentElement).color,
    ),
  );
  await field.fill("/par");
  await field.press("Tab");
  assert.equal(await field.inputValue(), "/parallel ");
  await field.fill("/too");
  await page.locator(".matches button").first().click();
  assert.equal(await field.inputValue(), "/tools ");
  await field.press("Enter");
  await page.locator(".matches").waitFor();
  await field.fill("");
  console.log("Slash completion, color and desktop filtering passed");
  await page.getByRole("button", { name: "Open project", exact: true }).click();
  await row("Two").waitFor();
  await page.setViewportSize({ width: 920, height: 620 });
  const filters = page.getByRole("button", { name: "Sort and filter" });
  const clear = page.getByRole("button", { name: "Clear filters" });
  await filters.click();
  await page.keyboard.press("ArrowDown");
  assert.equal(
    await page.locator(".sb-menu button:focus").innerText(),
    "Last updated",
  );
  if (process.env.SCREENSHOT)
    await page.screenshot({
      path: "out/sidebar-filter.png",
      clip: { x: 0, y: 0, width: 440, height: 620 },
    });
  await page.locator(".sb-menu button").filter({ hasText: "Provider" }).click();
  await page
    .locator(".sb-menu")
    .getByText("Claude Code", { exact: true })
    .click();
  await row("One").waitFor();
  assert.equal(await row("Two").count(), 0);
  await clear.click();
  await row("Two").click({ button: "right" });
  await page.locator(".sb-menu button").first().click();
  await filters.click();
  await page
    .locator(".sb-menu button")
    .filter({ hasText: "Pinned only" })
    .click();
  await row("Two").waitFor();
  assert.equal(await row("One").count(), 0);
  await clear.click();
  await row("Recent conversation").click({ button: "right" });
  await page.locator(".sb-menu").waitFor();
  await projectRow.waitFor();
  await page.keyboard.press("Escape");
  await page.locator(".sb-menu").waitFor({ state: "detached" });
  await row("Recent conversation").click();
  await page.locator(".sb-recent.selected").waitFor();
  await projectRow.waitFor();
  await row("Two").click();
  await page.locator(".sb-chats .selected").waitFor();
  const composer = page.getByRole("textbox", { name: "Message" });
  const checkDraft = async (name, expected) => {
    await page
      .locator(".chat")
      .getByText("Reply " + name, { exact: true })
      .waitFor();
    assert.equal(await composer.inputValue(), expected);
  };
  await checkDraft("Two", "");
  assert.equal(
    await page
      .locator(".chat article .markdown")
      .first()
      .evaluate((el) => getComputedStyle(el).fontSize),
    "13.5px",
  );
  await composer.fill("Two draft\nsecond line");
  await row("One").click();
  await checkDraft("One", "");
  await composer.fill("One draft");
  await row("Two").click();
  await checkDraft("Two", "Two draft\nsecond line");
  await row("Recent conversation").click();
  await checkDraft("Recent conversation", "");
  await composer.fill("Local draft");
  await projectRow.click();
  await checkDraft("Two", "Two draft\nsecond line");
  await row("One").click();
  await checkDraft("One", "One draft");
  await page.getByTitle("New chat", { exact: true }).click();
  await page.locator(".welcome textarea:enabled").waitFor();
  assert.equal(await composer.inputValue(), "");
  await composer.fill("New project draft");
  await row("Recent conversation").click();
  await checkDraft("Recent conversation", "Local draft");
  await projectRow.click();
  await page.locator(".sb-proj-row.active").waitFor();
  assert.equal(await composer.inputValue(), "New project draft");
  await row("Two").click();
  await checkDraft("Two", "Two draft\nsecond line");
  console.log("Reply size and per-chat draft restoration passed");
  const runningWorker = worker;
  await composer.fill("Keep this prompt");
  await composer.press("Enter");
  await row("One").click();
  await page.locator(".sb-running").waitFor();
  await page.locator(".chat").getByText("Reply One").waitFor();
  await row("Recent conversation").click();
  await page.locator(".chat").getByText("Reply Recent conversation").waitFor();
  assert.ok([...workers.values()].includes(runningWorker));
  await page.locator(".sb-running button").first().click();
  await page.locator(".chat").getByText("Keep this prompt").waitFor();
  await page.getByTitle("New chat", { exact: true }).click();
  await page.locator(".welcome textarea:enabled").waitFor();
  await composer.fill("Parallel prompt");
  await composer.press("Enter");
  await page.locator(".chat").getByText("Parallel prompt").waitFor();
  for (
    let n = 0;
    n < 100 && !fs.existsSync(path.join(project, "second-started"));
    n++
  )
    await new Promise((resolve) => setTimeout(resolve, 50));
  assert.ok(fs.existsSync(path.join(project, "second-started")));
  const titles = page.locator(".sb-running button span");
  const selectedTask = page.locator('.sb-running [aria-current="true"] span');
  for (const index of [0, 1, 1, 0, 1]) {
    const names = ["Two", "Parallel prompt"];
    assert.deepEqual(await titles.allTextContents(), names);
    await titles.nth(index).click();
    await page
      .locator(".chat")
      .getByText(index ? names[1] : "Keep this prompt")
      .waitFor();
    assert.equal(await selectedTask.innerText(), names[index]);
    assert.deepEqual(await titles.allTextContents(), names);
  }
  console.log("Task names, order and selection stayed stable");
  fs.writeFileSync(path.join(project, "ask-task"), "");
  await page.locator(".task-alerts button").waitFor();
  assert.equal(alerts, 1);
  await page.locator(".task-alerts button").click();
  await page.getByPlaceholder("Your answer").fill("Ada");
  await page.getByRole("button", { name: "Continue", exact: true }).click();
  await page.locator(".chat").getByText("First completed").waitFor();
  await page
    .locator(".sb-running button")
    .filter({ hasText: "Parallel prompt" })
    .click();
  fs.writeFileSync(path.join(project, "finish-task"), "");
  await page.locator(".chat").getByText("Work completed").waitFor();
  // Final text can arrive while the worker is still recording file changes.
  await page.locator('.sb-running [aria-current="true"]').waitFor({ state: "detached" });
  await row("Parallel prompt").waitFor();
  const saved = JSON.parse(fs.readFileSync(store(project))).sessions;
  assert.equal(saved.length, 3);
  assert.equal(
    saved.find((chat) => chat.name === "Two").turns.at(-1).text,
    "First completed",
  );
  await row("Two").click();
  await page.locator(".chat").getByText("First completed").waitFor();
  await page.locator(".chat").getByText("Keep this prompt").waitFor();
  await composer.fill("My unsent draft");
  for (const [key, expected] of [
    ["Shift+ArrowUp", "Keep this prompt"],
    ["Shift+ArrowUp", "Two"],
    ["Shift+ArrowUp", "Two"],
    ["Shift+ArrowDown", "Keep this prompt"],
    ["Shift+ArrowDown", "My unsent draft"],
  ]) {
    await composer.press(key);
    assert.equal(await composer.inputValue(), expected);
  }
  await composer.fill("");
  console.log("Prompt recall and draft restoration passed");
  await remove(row("Parallel prompt"));
  // A simultaneous writer must not make a failed deletion look successful.
  const original = fs.readFileSync(store(project));
  fs.appendFileSync(store(project), " ");
  await row("One").click({ button: "right" });
  await page.locator(".sb-menu .danger").click();
  await page.getByText(/Could not remove the chat/).waitFor();
  assert.equal(await row("One").count(), 1);
  fs.writeFileSync(store(project), original);
  await remove(row("One"));
  await remove(row("Two"));
  assert.equal(JSON.parse(fs.readFileSync(store(project))).sessions.length, 0);
  await page.reload();
  await page.locator(".sb-proj-row.active").waitFor();
  assert.equal(await page.locator(".sb-chats .sb-chat").count(), 0);
  await row("Recent conversation").click();
  await page.locator(".sb-recent.selected").waitFor();
  await remove(row("Recent conversation"));
  await projectRow.waitFor();
  await projectRow.click();
  await page.locator(".sb-proj-row.active").waitFor();
  await remove(projectRow);
  // The native sidebar store is authoritative. Browser storage is only
  // a fallback for older installations.
  for (
    let i = 0;
    i < 100 &&
    (sidebar.lastTarget !== "chat" || sidebar.projects?.length !== 0);
    i++
  )
    await new Promise((resolve) => setTimeout(resolve, 50));
  assert.equal(sidebar.lastTarget, "chat");
  assert.deepEqual(sidebar.projects, []);
  await page.evaluate(() =>
    localStorage.setItem(
      "tria.projects",
      JSON.stringify([{ name: "Example", path: "stale" }]),
    ),
  );
  await page.reload();
  await page.locator(".welcome textarea:enabled").waitFor();
  assert.equal(await projectRow.count(), 0);
  assert.equal(await row("Recent conversation").count(), 0);
  assert.deepEqual(sidebar.projects, []);
  console.log("Sidebar navigation and reload passed");
  await page.locator('button[title="Settings"]').click();
  await page.getByText("Providers & Auth", {exact:true}).click();
  await page.getByText("Add API key", {exact:true}).click();
  await page.locator('input[name="base"]').fill("http://127.0.0.1:9999/v1");
  await page.locator('input[name="model"]').fill("demo-model");
  await page.locator('input[type="password"][name="secret"]').fill("test-only-api-key");
  await page.getByRole("button",{name:"Use API",exact:true}).click();
  await page.getByText(/127\.0\.0\.1:9999/).first().waitFor();
  assert.doesNotMatch(await page.locator("body").innerText(),/test-only-api-key/);
  await page.getByRole("button",{name:"Disconnect",exact:true}).click();
  await page.getByText("Add API key", {exact:true}).waitFor();
  console.log("Desktop API configuration and disconnect passed");
} catch (error) {
  console.error(await page.locator("body").innerText(), sidebar);
  throw error;
} finally {
  for (const proc of workers.values()) proc.stdin.end();
  await browser.close();
  fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
}
