// The headless renderer talks to the real sample worker through a test-only channel.
import { fixtureProgram } from "../tests/fixture.mjs";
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
const workers = new Map();
const targets = [];
const actions=[];
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "tria-ui-"));
fixtureProgram(
  path.join(dir, "codex"),
  `
if(process.argv[2]==="login"){console.error("Not logged in");process.exit(1)}
if(process.argv[2]==="app-server")process.exit(1)
`,
);
fixtureProgram(
  path.join(dir, "claude"),
  `
const fs=require("node:fs"), file=require("node:path").join(process.env.HOME,"fixture-logout");
if(process.argv[2]==="auth"){
 if(process.argv[3]==="logout")fs.writeFileSync(file,"done");
 else if(process.argv[3]==="status")console.log(JSON.stringify({loggedIn:!fs.existsSync(file)}))
}else console.log("--effort low medium high")
`,
);
fixtureProgram(path.join(dir,"rtk"),`
if(process.argv[2]==="init"){
  const fs=require("node:fs"),path=require("node:path");
  if(process.argv.slice(2).join(" ")!=="init -g --agent claude --auto-patch")process.exit(1);
  fs.writeFileSync(path.join(process.env.HOME,"settings.json"),JSON.stringify({hooks:{PreToolUse:[{hooks:[{type:"command",command:"rtk hook claude"}]}]}}));
}else console.log(JSON.stringify({summary:{total_commands:42,total_saved:600,total_input:1000,total_output:400,avg_savings_pct:60}}))
`);
fixtureProgram(path.join(dir,"agy"),'if(process.argv[2]==="usage")console.log(JSON.stringify({command:{data:{groups:[{name:"Gemini",buckets:[{window:"daily",remaining_fraction:0.42}]}]}}}));else console.log("usage")');
try {
  await page.route("http://tria.test/**", (r) => {
    const file = new URL(r.request().url()).pathname;
    return r.fulfill({
      path: path.join("dist", file === "/" ? "index.html" : file),
    });
  });
  let recording=false;
  await page.exposeFunction("bridge", async (cmd, args) => {
    if(cmd==="request"&&["voice","voiceCancel"].includes(args.message.type)){
      const finish=recording&&args.message.type==="voice";
      recording=!recording&&args.message.type==="voice";
      await page.evaluate(({id,recording,finish})=>{
        window.deliver(id,{type:"progress",voiceStatus:recording?"Listening":"",voiceFrame:{partial:"Draft a release note",started:Date.now()-5000,levels:Array.from({length:34},(_,i)=>Math.abs(Math.sin(i*.7)*Math.cos(i*.21)))}});
        if(finish)window.deliver(id,{type:"draft",text:"Draft a release note"});
      },{id:args.worker,recording,finish});
      return;
    }
    if(cmd==="choose_attachments"){
      const folder=path.join(dir,"Local chats");
      fs.copyFileSync("src/mountain.webp",path.join(folder,"mountain.webp"));
      fs.writeFileSync(path.join(folder,"sample.md"),"File content");
      return ["mountain.webp","sample.md"].map(name=>path.join(folder,name));
    }
    if (cmd === "open_project") {
      targets.push(args.target);
      const id = args.events?.id ?? 0;
      fs.mkdirSync(path.join(dir, "Local chats"), { recursive: true });
      const proc = spawn(
        process.execPath,
        [
          path.resolve("src-tauri/resources/engine/worker/main.mjs"),
          ...(args.target === "demo"
            ? ["--demo"]
            : ["--desktop-worker", "--local-chat"]),
        ],
        {
          cwd: path.join(dir, "Local chats"),
          env: {
            ...process.env,
            ANTHROPIC_DEFAULT_SONNET_MODEL: "fixture-model",
            ANTHROPIC_BASE_URL: "",
            ANTHROPIC_API_KEY: "",
            ANTHROPIC_AUTH_TOKEN: "",
            CLAUDE_CODE_OAUTH_TOKEN: "",
            CLAUDE_CONFIG_DIR: dir,
            HOME: dir,
            USERPROFILE: dir,
            PATH: dir + path.delimiter + process.env.PATH,
          },
        },
      );
      workers.set(id, proc);
      createInterface({ input: proc.stdout }).on("line", (line) =>
        page
          .evaluate(({id,data}) => window.deliver(id, data), {id, data: JSON.parse(line)})
          .catch(() => {}),
      );
      return true;
    }
    if(cmd==="request"){
      actions.push(args.message);
      const targetWorker = workers.get(args.worker);
      targetWorker?.stdin.write(JSON.stringify(args.message) + "\n");
    }
  });
  await page.addInitScript(() => {
    let nextId = 1;
    const channels = new Map();
    window.deliver = (id, message) => {
      const ch = channels.get(id);
      if (ch) ch.cb({ index: ch.i++, message });
    };
    window.__TAURI_INTERNALS__ = {
      invoke: window.bridge,
      transformCallback: (cb) => {
        const id = nextId++;
        channels.set(id, { cb, i: 0 });
        return id;
      },
    };
  });
  await page.goto("http://tria.test/");
  const click = (name) =>
    page.getByRole("button", { name, exact: true }).first().click();
  await page.getByText("Choose your default setup").waitFor();
  if(process.env.SCREENSHOT)await page.screenshot({path:"out/setup.png"});
  await page.getByLabel("CLI",{exact:true}).selectOption("claude");
  await page.getByLabel("Model",{exact:true}).selectOption("fixture-model");
  await page.getByLabel("Effort",{exact:true}).selectOption("high");
  await click("Save defaults");
  await page.locator(".default-setup").waitFor({state:"detached"});
  await page.getByTitle("Reasoning effort").filter({hasText:"high"}).waitFor();
  if (process.env.SCREENSHOT)
    await page.screenshot({ path: "out/welcome.png" });
  const box=page.getByLabel("Message",{exact:true});
  await box.click();
  assert.ok(await box.evaluate(el=>document.activeElement===el&&getComputedStyle(el).cursor==="text"));
  await click("Upload file or image");
  await click("Preview mountain.webp");
  await page.locator(".image-viewer[open]").waitFor();
  await click("Close preview");
  await click("Remove mountain.webp");
  await click("Remove sample.md");
  await box.evaluate(async el=>{
    const file=await (await fetch("/"+document.querySelector(".mountain").src.split("/").slice(-2).join("/"))).blob();
    const dt=new DataTransfer();
    dt.items.add(new File([file],"test.png",{type:"image/png"}));
    el.dispatchEvent(new ClipboardEvent("paste",{clipboardData:dt,bubbles:true,cancelable:true}));
  });
  await page.locator(".upload-chip img").first().waitFor();
  assert.ok(await page.locator(".upload-chip img").first().evaluate(async el=>{await el.decode();return el.naturalWidth>0}));
  await page.locator(".upload-chip button[aria-label^=Remove]").click();
  await page.locator(".upload-chip").waitFor({state:"detached"});
  await page.getByTitle("Dictate").click();
  await page.getByText("Draft a release note").waitFor();
  assert.equal(await page.locator(".record-wave span").count(),34);
  if(process.env.SCREENSHOT)await page.screenshot({path:"out/dictation.png"});
  await click("Cancel");
  await box.waitFor();
  assert.equal(await box.inputValue(),"");
  await page.getByTitle("Dictate").click();
  await click("Finish dictation");
  await box.waitFor();
  assert.equal(await box.inputValue(),"Draft a release note");
  await box.fill("");
  const logo = await page.locator("nav h2").boundingBox();
  const toggle = await page.locator(".collapse").boundingBox();
  assert.ok(
    Math.abs(logo.y + logo.height / 2 - toggle.y - toggle.height / 2) < 2 &&
      toggle.x > logo.x,
  );
  await click("Collapse sidebar");
  assert.ok(
    (await page.locator(".collapse").boundingBox()).y >
      (await page.locator("nav h2").boundingBox()).y,
  );
  for (const name of [
    "Expand sidebar",
    "New chat",
    "Search",
    "Workflows",
    "Specialists",
    "Open folder",
    "Settings",
  ])
    await page.getByTitle(name, { exact: true }).first().waitFor();
  if (process.env.SCREENSHOT) await page.screenshot({ path: "out/rail.png" });
  await click("Workflows");
  await click("New workflow");
  await click("Audit → Fix");
  await page.getByPlaceholder("workflow-name").fill("test-audit-fix");
  await click("Save");
  await page.getByText("Saved", { exact: true }).waitFor();
  await page.getByText("/test-audit-fix",{exact:true}).first().waitFor();
  if (process.env.SCREENSHOT)
    await page.screenshot({ path: "out/workflows.png" });
  assert.deepEqual(targets, ["chat"]);
  await page.keyboard.press("Escape");
  await page.locator("dialog").waitFor({ state: "detached" });
  await click("Expand sidebar");
  await page.reload();
  await page.getByTitle("Reasoning effort").filter({hasText:"high"}).waitFor();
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
  await click("Hide changes");
  assert.equal(await page.locator("aside").count(), 0);
  await click("Show changes");
  await page.locator("aside").waitFor();
  await click("Settings");
  await page.getByLabel("Open files in editor").waitFor();
  await page.setViewportSize({width:1000,height:620});
  await click("Permissions");
  await page.getByText("Command approvals",{exact:true}).waitFor();
  assert.equal(await page.locator(".st-mode-grid").count(),0);
  for(const scope of ["session","always"]){
    await click("Add approval");
    await page.getByLabel("Exact command").fill("git status");
    await page.getByLabel("Approval duration").selectOption(scope);
    await click("Save approval");
    await page.getByText("git status",{exact:true}).waitFor();
    await click("Revoke");
    await page.getByText("Saved approvals · 0").waitFor();
  }
  await click("Chat context");
  await click("Minimal");
  await page.getByText("Settings saved").waitFor();
  const pin=page.getByLabel("New pinned note");
  assert.equal(await pin.getAttribute("maxlength"),"500");
  for(let i=0;i<5;i++){
    await pin.fill("Note "+i);await click("Pin note");
    await page.locator(".pin-text").filter({hasText:"Note "+i}).waitFor();
  }
  assert.equal(await pin.count(),0);
  await click("Delete note 1");await pin.waitFor();
  await click("Project rules");
  await click("Edit exclusions");
  const excluded=page.getByLabel("Excluded paths");
  assert.ok((await excluded.inputValue()).includes("node_modules/"));
  await click("Clear list");await excluded.fill("private/");
  await click("Save exclusions");await page.getByText("Exclusions saved").waitFor();
  await click("Chat context");await page.getByText("Pinned notes · 4/5").waitFor();
  await click("Project rules");await click("Edit exclusions");
  assert.equal(await excluded.inputValue(),"private/");
  await click("Restore defaults");await click("Save exclusions");
  await page.getByText("Exclusions saved").waitFor();
  await page.locator(".st-item").filter({hasText:"TRIA.md"}).locator("button").first().click();
  const rule=page.getByLabel("Rule content");
  const content=Array.from({length:120},(_,i)=>"Rule "+i).join("\n");
  await rule.fill(content);
  assert.ok(await rule.evaluate(el=>{el.scrollTop=80;return el.scrollTop>0}));
  await click("Save TRIA.md");
  await page.getByText("Saved TRIA.md").waitFor();
  await page.locator(".st-item").filter({hasText:"TRIA.md"}).getByRole("button",{name:"Edit",exact:true}).click();
  assert.equal(await rule.inputValue(),content);
  await click("MCP servers");
  await page.getByLabel("MCP provider").waitFor();
  await page.setViewportSize({width:1360,height:850});
  await click("Providers & Auth");
  const heading=page.locator(".accounts-heading");
  assert.ok(await heading.evaluate(el=>el.getBoundingClientRect().right-el.querySelector("button").getBoundingClientRect().right<3));
  const claude = page.locator('[data-provider="claude"]');
  await claude.getByText("Signed in").waitFor();
  await page
    .locator('[data-provider="codex"]')
    .getByText("Signed out")
    .waitFor();
  assert.equal(await page.locator('[data-provider="codex"],[data-provider="agy"]').getByText("Use",{exact:true}).count(),0);
  assert.equal(await claude.getByText("Sign in").count(), 0);
  const checks=()=>actions.filter(m=>m.action==="auth.status").length;
  const initialChecks=checks();
  assert.ok(initialChecks>0);
  await click("Workflow defaults");
  assert.equal(await page.getByRole("button",{name:"Use chat model"}).count(),3);
  await click("Chat context");
  await page.getByRole("heading",{name:"Prompt improvement"}).waitFor();
  await click("Preview");
  await page.getByText("Rewrite model",{exact:true}).waitFor();
  await click("Off");
  await page.getByText("Rewrite model",{exact:true}).waitFor({state:"detached"});
  await click("Providers & Auth");
  await page.evaluate(()=>window.dispatchEvent(new Event("focus")));
  await claude.getByText("Signed in").waitFor();
  assert.equal(checks(),initialChecks);
  await click("Refresh");
  await claude.getByText("Signed in").waitFor();
  assert.equal(checks(),initialChecks+1);
  if (process.env.SCREENSHOT)
    await page.screenshot({ path: "out/accounts.png" });
  await claude.getByText("Log out").click();
  await claude.getByText("Cancel").click();
  assert.ok(!fs.existsSync(path.join(dir, "fixture-logout")));
  await claude.getByText("Log out").click();
  await claude.getByText("Confirm logout").click();
  await claude.getByText("Signed out").waitFor();
  await page.keyboard.press("Escape");
  await click("Settings"); await click("Providers & Auth");
  await claude.getByText("Signed out").waitFor();
  assert.equal(checks(),initialChecks+1);
  await page.keyboard.press("Escape");
  await click("Specialists");
  await click("Create specialist");
  await page.getByPlaceholder("specialist-name").fill("ui-qa");
  await page.getByPlaceholder(/Describe this specialist/).fill("Review keyboard navigation and accessibility.");
  await click("Save");
  await page.getByText("/ui-qa",{exact:true}).first().waitFor();
  if (process.env.SCREENSHOT) await page.screenshot({ path: "out/agents.png" });
  await page.keyboard.press("Escape");
  await click("Workflows");
  await page.getByText("/test-audit-fix", { exact: true }).first().waitFor();
  await page.getByLabel("Role preset").selectOption("/ui-qa");
  await page.getByPlaceholder("Describe what this step should do…").filter({visible:true}).first().waitFor();
  await page.keyboard.press("Escape");
  const input = page.locator(".composer textarea");
  await input.fill("/tools");
  await input.press("Enter");
  assert.equal(await input.inputValue(), "/tools ");
  await input.press("Enter");
  for(const cmd of ["/checkpoint","/diff","/handoff","/native","/export","/sessions"])await page.locator(".matches").getByText(cmd).first().waitFor();
  const start=actions.length;
  await input.fill("/usage");
  await input.press("Enter");
  await page.locator(".usage-provider").getByText("Claude Code").waitFor();
  assert.ok(actions.slice(start).every(m=>m.type==="studio"&&["usage.data","usage.limits","profiles.list","profiles.usage"].includes(m.action)));
  await page.getByText("42% left").waitFor();
  await click("Check Antigravity limits");
  await page.getByText("42% left").waitFor();
  if(process.env.SCREENSHOT)await page.screenshot({path:"out/usage.png"});
  await page.getByLabel("Limit warning threshold").fill("50");
  await page.getByText(/under 50%/).waitFor();
  await click("Weekly");
  await click("Daily");
  await click("Tools & Diagnostics");
  await page.getByText("600 tokens saved").waitFor();
  await click("Configure RTK");
  await page.getByLabel("RTK provider").selectOption("claude");
  await click("Enable for Claude Code");
  await page.getByText(/RTK is configured for Claude Code/).waitFor();
  await click("Manage RTK");
  await page.getByText(/already configured for Claude Code/).waitFor();
  assert.equal(await page.getByRole("button",{name:"Enable for Claude Code"}).count(),0);
  if(process.env.SCREENSHOT)await page.screenshot({path:"out/rtk.png"});
  assert.equal(await page.locator(".st-tool-card").count(),0);
  await page.keyboard.press("Escape");
  await input.fill("/mo");
  await page.locator(".matches").getByText("/mode").waitFor();
  await input.fill("/mode plan");
  await input.press("Enter");
  await page
    .locator(".composer button")
    .filter({ hasText: /^plan$/i })
    .waitFor();
  await page.getByTitle("New chat").click();
  await page.locator(".welcome").waitFor();
  await page.getByTitle("Switch CLI").click();
  await page
    .locator(".options button")
    .filter({ hasText: /^claude/ })
    .click();
  await page.getByTitle("Switch CLI").click();
  await page
    .locator(".options .selected")
    .filter({ hasText: /claude/ })
    .waitFor();
  await page.keyboard.press("Escape");
  await page.getByTitle("Choose model").click();
  await page.locator("dialog").waitFor();
  assert.ok(await page.locator(".welcome").isVisible());
  await page
    .locator(".options button")
    .filter({ hasText: "fixture-model" })
    .click();
  await page
    .locator(".options button")
    .filter({ hasText: /^high$/ })
    .click();
  await page
    .getByTitle("Reasoning effort")
    .filter({ hasText: "high" })
    .waitFor();
  await page.getByTitle("Reasoning effort").click();
  await page
    .locator(".options .selected")
    .filter({ hasText: /high/ })
    .waitFor();
  await page.keyboard.press("Escape");
  await page.getByTitle("Choose model").click();
  await page
    .locator(".options .selected")
    .filter({ hasText: "fixture-model" })
    .waitFor();
  assert.ok(await page.locator(".welcome").isVisible());
  if (process.env.SCREENSHOT) await page.screenshot({ path: "out/models.png" });
  await page.keyboard.press("Escape");
  assert.deepEqual(targets, ["chat","chat", "demo", "chat"]);
  assert.deepEqual(errors, []);
  console.log("Desktop demo passed");
} catch (e) {
  console.error(await page.locator("body").innerText(), errors);
  throw e;
} finally {
  for (const p of workers.values()) p?.stdin.end();
  await browser.close();
  fs.rmSync(dir, { recursive: true, force: true });
}
