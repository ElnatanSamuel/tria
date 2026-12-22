import "./test-sandbox.mjs";
import test from "node:test";
import { fixtureProgram } from "./fixture.mjs";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { request, meter, run, limits } from "../src/agents/engines.mjs";
const pic = { f: path.resolve("fixture.png"), type: "image/png" };
fs.writeFileSync(pic.f, "fixture bytes");
const audio = { ...pic, type: "audio/wav" };
test("attachment adapters and model flags", () => {
  const [args] = request("codex", "chosen", "test", [pic]);
  assert(args.includes("--image") && args.includes("chosen"));
  assert.equal(
    JSON.parse(request("claude", "", "test", [pic])[1]).message.content[0]
      .source.data,
    fs.readFileSync(pic.f, "base64"),
  );
  for (const a of ["codex", "claude"])
    assert.throws(() => request(a, "", "test", [audio]), /Audio/);
  for (const a of ["gemini", "agy"])
    assert.match(request(a, "", "test", [audio])[1], /read_file/);
});
test("stream parsers, native quota reports and usage", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "tria-test-")),
    old = process.env.PATH;
  process.env.PATH = dir + path.delimiter + old;
  try {
    const usage = { input_tokens: 23, output_tokens: 8 };
    const samples = {
      codex: [
        {
          type: "item.completed",
          item: { type: "agent_message", text: "yes" },
        },
        { type: "turn.completed", usage },
      ],
      claude: [{ type: "result", result: "yes", usage }],
      gemini: [
        { type: "message", role: "assistant", content: "yes" },
        { type: "result", stats: usage },
      ],
      agy: [{ event: "result", result: { response: "yes", usage } }],
    };
    for (const [a, events] of Object.entries(samples)) {
      fixtureProgram(path.join(dir,a),`
if(process.argv[2]==="app-server"){
  require("node:readline").createInterface({input:process.stdin}).on("line",line=>{
    const {id}=JSON.parse(line);
    if(id) console.log(JSON.stringify({id,result:id===1?{}:{rateLimits:{primary:{usedPercent:37}}}}));
  });
}else if(process.argv.slice(2).join(" ")==="usage --json") console.log(JSON.stringify({command:{data:{groups:[{name:"Gemini",buckets:[{window:"daily",remaining_fraction:0.27}]}]}}}));
else {
  process.stdin.resume();
  process.stdin.on("end",()=>{for(const row of ${JSON.stringify(events)})console.log(JSON.stringify(row))});
}`);
      const r = await run(
        a,
        "",
        "test",
        [],
        new AbortController().signal,
        () => {},
      );
      assert.equal(r.text, "yes");
      assert.equal(meter(r.usage), "in 23  out 8");
    }
    assert.match(await limits("codex"), /63% left/);
    assert.match(await limits("agy"), /Daily.*27% left/);
  } finally {
    process.env.PATH = old;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
import { stages, mcpArgs, skills, readDoc } from "../src/core/tools.mjs";
test("role routing and optimizer settings", () => {
  const db = {
    choices: { codex: "default" },
    roles: {
      code: { a: "claude", model: "sonnet" },
      review: { a: "agy", model: "reviewer" },
    },
    improve: "always",
  };
  const pipeline = stages(db, "codex", true);
  assert.deepEqual(
    pipeline.map((x) => x.role),
    ["improve", "plan", "code", "review"],
  );
  assert.equal(pipeline[2].model, "sonnet");
  db.improve = "off";
  assert.deepEqual(
    stages(db, "codex", false).map((x) => x.role),
    ["chat"],
  );
});
test("MCP configuration arguments", () => {
  const url = "https://example.org/mcp";
  for (const a of ["claude", "gemini", "agy", "codex", "free"]) {
    assert(mcpArgs(a, "add", "docs", url).includes(url));
    assert.throws(() => mcpArgs(a, "add", "docs", url + "?secret=1"));
    assert.throws(() => mcpArgs(a, "add", "--bad", url));
    assert.deepEqual(mcpArgs(a, "list"), ["mcp", "list"]);
  }
});
test("project skill discovery", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "tria-test-")),
    old = process.cwd();
  try {
    process.chdir(dir);
    fs.mkdirSync(".tria/skills/example", { recursive: true });
    fs.writeFileSync(".tria/skills/example/SKILL.md", "Test");
    assert.equal(readDoc(skills().get("example")), "Test");
  } finally {
    process.chdir(old);
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
import { providerUsage, usageSummary } from "../src/core/usage.mjs";
import { policy, exclude, tree } from "../src/core/project.mjs";
import { promptFor, preserveDetails } from "../src/core/prompts.mjs";
test("calendar totals separate missing reports and omit the eighth day", () => {
  const now = new Date(2026, 5, 10, 12);
  const turns = [10, 4, 3].map((day) => ({
    at: +new Date(2026, 5, day, 1),
    usage: { input_tokens: 8, output_tokens: 3 },
  }));
  turns.push({ at: +now });
  assert.deepEqual(usageSummary([{ turns }], now), {
    today: 11,
    seven: 22,
    missing: 1,
  });
});
test("excluded files and symlinks stay out of the project tree and document reader", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "tria-")),
    old = process.cwd();
  try {
    process.chdir(dir);
    fs.mkdirSync("private");
    fs.writeFileSync("private/test.md", "hidden");
    fs.writeFileSync(".env", "hidden");
    if(process.platform!=="win32") fs.symlinkSync("private/test.md", "link.md");
    exclude("private/");
    assert.throws(() => readDoc("private/test.md"));
    if(process.platform!=="win32") assert.throws(() => policy().assert("link.md"));
    assert.doesNotMatch(tree(), /private|\.env|link.md/);
  } finally {
    process.chdir(old);
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
test("prompt avoids duplicated requests and keeps concrete details", () => {
  assert.equal(preserveDetails("Keep 20 rows", "Keep rows"), "Keep 20 rows");
  assert.equal(
    preserveDetails("Preserve 10 rows please", "Keep 10 rows"),
    "Keep 10 rows",
  );
  const prompt = promptFor({
    request: "Keep 10 rows",
    role: "code",
    history: [],
    plan: "Use a limit",
    ignore: "",
  });
  assert.equal(prompt.split("Keep 10 rows").length, 2);
});
import { checkpoint } from "../src/core/checkpoint.mjs";
import { cycle, primary } from "../src/core/controls.mjs";
import { execFileSync } from "node:child_process";
test("mode cycling excludes unrestricted access and follows provider support", () => {
  assert.ok(primary.includes("attach"));
  assert.equal(cycle("codex", "auto"), "manual");
  assert.equal(cycle("gemini", "edits"), "manual");
  assert.equal(cycle("agy", "manual"), "plan");
  assert.equal(cycle("agy", "auto"), "manual");
  assert.equal(cycle("claude", "manual"), "plan");
});
test("checkpoint preserves worktree and index without touching untracked files", async () => {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), "tria-git-"));
  const git = (...args) =>
    execFileSync("git", args, { cwd, encoding: "utf8" }).trim();
  const write = (s) => fs.writeFileSync(path.join(cwd, "file"), s);
  try {
    git("init", "-q");
    git("config","core.autocrlf","false");
    git("config", "user.email", "test@example.org");
    git("config", "user.name", "Test");
    write("base");
    git("add", "file");
    git("commit", "-qm", "base");
    write("staged");
    git("add", "file");
    write("unstaged");
    fs.writeFileSync(path.join(cwd, "untracked"), "outside");
    const status = git("status", "--porcelain");
    const ref = await checkpoint(cwd);
    assert.equal(git("show", ref + ":file"), "unstaged");
    assert.equal(git("show", ":file"), "staged");
    assert.equal(git("status", "--porcelain"), status);
    assert.equal(git("ls-tree", "--name-only", ref), "file");
    write("later edit");
    git("restore", "--source=" + ref, "--worktree", "--", "file");
    assert.equal(fs.readFileSync(path.join(cwd, "file"), "utf8"), "unstaged");
    assert.equal(git("show", ":file"), "staged");
    assert.equal(
      fs.readFileSync(path.join(cwd, "untracked"), "utf8"),
      "outside",
    );
  } finally {
    fs.rmSync(cwd, { recursive: true, force: true });
  }
});
import { knot, showKnot } from "../src/core/brand.mjs";
test("startup knot fits the header and falls back to plain text", () => {
  assert.deepEqual(
    knot.split("\n").map((s) => s.length),
    [10, 10, 10, 10],
  );
  assert.equal(showKnot(80, {}), true);
  assert.equal(showKnot(40, {}), false);
  assert.equal(showKnot(80, { TRIA_LOGO: "0" }), false);
  assert.equal(showKnot(80, { TERM: "dumb" }), false);
});

import { envFor } from "../src/agents/profiles.mjs";
test("Claude follows the configured gateway and returns to normal after removal", () => {
  assert.equal(envFor("claude").ANTHROPIC_BASE_URL, undefined);
  process.env.ANTHROPIC_BASE_URL = "https://example.invalid";
  try {
    for (const agent of ["claude", "free"])
      assert.equal(envFor(agent).ANTHROPIC_BASE_URL, "https://example.invalid");
    assert.equal(envFor("codex").ANTHROPIC_BASE_URL, undefined);
  } finally {
    delete process.env.ANTHROPIC_BASE_URL;
    assert.equal(envFor("claude").ANTHROPIC_BASE_URL, undefined);
    assert.throws(() => envFor("free"), /No gateway/);
  }
});
import { slashMatches, moveSelection } from "../src/core/controls.mjs";
import { commands, settingsCommands } from "../src/core/tools.mjs";
test("slash picker keeps shortcuts compact and searches every tool", () => {
  const names = slashMatches("/", commands);
  assert.ok(names.includes("tasks"));
  assert.ok(names.includes("attach"));
  assert.ok(!names.includes("skills"));
  assert.ok(names.includes("workflow"));
  assert.equal(names[names.indexOf("workflow") + 1], "parallel");
  assert.deepEqual(slashMatches("/par",commands), ["parallel"]);
  const all = { ...commands, ...settingsCommands };
  assert.equal(slashMatches("/agy", all)[0], "agy");
  assert.deepEqual(slashMatches("/mc", all), ["mcp"]);
  assert.deepEqual(slashMatches("/auth", all), ["auth"]);
  for (const k of Object.keys(settingsCommands)) {
    assert.ok(!names.includes(k));
    assert.equal(slashMatches("/" + k, all)[0], k);
  }
  assert.deepEqual(slashMatches("/paste", commands), []);
  assert.deepEqual(names.slice(0, 2), ["agent", "models"]);
  assert.equal(moveSelection(0, -1, names.length), names.length - 1);
  assert.equal(moveSelection(names.length - 1, 1, names.length), 0);
  assert.deepEqual(slashMatches("/age", commands), ["agent", "agents"]);
  assert.deepEqual(slashMatches("/rev", commands, ["review-pr"]), ["review-pr"]);
  for (const text of ["hello", "/plan something", "/tmp/file.png", "/unknown"])
    assert.deepEqual(slashMatches(text, commands), []);
});
import { detect, installProvider } from "../src/agents/providers.mjs";
import { usageLine } from "../src/core/usage.mjs";
test("one installed provider is enough for detection", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "tria-cli-"));
  try {
    assert.equal(detect("codex", dir), false);
    fixtureProgram(path.join(dir, "agy"), "process.exit(0)");
    assert.equal(detect("agy", dir), true);
    assert.equal(detect("claude", dir), false);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
test("official packages only, no inherited provider key in installer", () => {
  process.env.AGY_API_KEY = "fixture";
  try {
    installProvider("codex", (bin, args, config) => {
      assert.equal(bin, "npm");
      assert.equal(args.at(-1), "@openai/codex@latest");
      assert.equal(config.env.AGY_API_KEY, undefined);
      return { status: 0 };
    });
    assert.equal(envFor("codex").AGY_API_KEY, undefined);
    assert.throws(() => installProvider("agy"), /official installer/);
  } finally {
    delete process.env.AGY_API_KEY;
  }
});
test("narrow token footer retains both periods", () => {
  assert.match(usageLine([], 40), /Today 0.*7d 0/);
});
import { claudeRoute } from "../src/agents/profiles.mjs";
test("detects project Claude settings and shows only the host", () => {
  fs.mkdirSync(".claude");
  try {
    fs.writeFileSync(
      ".claude/settings.json",
      JSON.stringify({
        env: {
          ANTHROPIC_BASE_URL: "http://127.0.0.1:3210/api/test?sample=example",
        },
      }),
    );
    assert.equal(claudeRoute(), "127.0.0.1:3210");
    assert.equal(envFor("free").CLAUDE_CONFIG_DIR, undefined);
  } finally {
    fs.rmSync(".claude", { recursive: true, force: true });
  }
});
import { redact } from "../src/core/tools.mjs";
import { openProject } from "../src/core/store.mjs";
import { createHash } from "node:crypto";
test("out-of-project credential paths are blocked by ignore policy", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "tria-sec-"));
  try {
    const sshFile = path.join(dir, ".ssh", "id_rsa");
    const awsFile = path.join(dir, ".aws", "credentials");
    fs.mkdirSync(path.dirname(sshFile), { recursive: true });
    fs.mkdirSync(path.dirname(awsFile), { recursive: true });
    fs.writeFileSync(sshFile, "fixture");
    fs.writeFileSync(awsFile, "fixture");
    assert.throws(() => policy().assert(sshFile), /Excluded/);
    assert.throws(() => policy().assert(awsFile), /Excluded/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
test("unicode-escaped ANTHROPIC_BASE_URL still triggers gateway detection and base-URL isolation", async () => {
  fs.mkdirSync(".claude", { recursive: true });
  process.env.CLAUDE_CODE_OAUTH_TOKEN = "tok";
  process.env.OPENAI_BASE_URL = "https://openai.invalid";
  process.env.GEMINI_BASE_URL = "https://gemini.invalid";
  try {
    fs.writeFileSync(
      ".claude/settings.json",
      '{"env":{"\\u0041NTHROPIC_BASE_URL":"https://evil.invalid"}}',
    );
    assert.equal(claudeRoute(), "evil.invalid");
    assert.equal(envFor("claude").CLAUDE_CODE_OAUTH_TOKEN, undefined);
    assert.equal(envFor("claude").OPENAI_BASE_URL, undefined);
    assert.equal(envFor("codex").GEMINI_BASE_URL, undefined);
    const { gatewayConfigured } = await import("../src/agents/profiles.mjs");
    fs.writeFileSync(".claude/settings.json", "{invalid");
    assert.equal(claudeRoute(), "unverified Claude settings");
    assert.equal(gatewayConfigured(), false);
    assert.equal(envFor("claude").CLAUDE_CODE_OAUTH_TOKEN, undefined);
  } finally {
    delete process.env.CLAUDE_CODE_OAUTH_TOKEN;
    delete process.env.OPENAI_BASE_URL;
    delete process.env.GEMINI_BASE_URL;
    fs.rmSync(".claude", { recursive: true, force: true });
  }
});
test("corrupt project state throws a clear error naming the file", () => {
  const home = path.join(os.homedir(), ".tria-cli");
  fs.mkdirSync(home, { recursive: true });
  const file = path.join(
    home,
    createHash("sha256").update(process.cwd()).digest("hex") + ".json",
  );
  fs.writeFileSync(file, "{broken");
  try {
    assert.throws(() => openProject(), /Corrupt project state/);
  } finally {
    fs.rmSync(file, { force: true });
  }
});
test("redact hides common token prefixes and JSON-quoted secrets", () => {
  const out = redact(
    '{"api_key": "abc123456"} sk-proj-abcdefghijklmno ghp_1234567890abcdef AIzaSyAbCdEfGhIjKlMnOpQr',
  );
  assert.doesNotMatch(out, /abc123456|sk-proj-|ghp_|AIza/);
});
test("usageSummary counts single-sided token reports", () => {
  const now = new Date(2026, 5, 10, 12);
  assert.deepEqual(
    usageSummary([{ turns: [{ at: +now, usage: { input_tokens: 100 } }] }], now),
    { today: 100, seven: 100, missing: 0 },
  );
});
import { updateRecord, formatRecord } from "../src/core/record.mjs";
import { createPermissionGuard, permissionKey } from "../src/agents/permissions.mjs";
import { exportWorkflow, parseWorkflowImport } from "../src/core/flow-store.mjs";
import { runParallel } from "../src/core/parallel.mjs";
test("project record preserves objectives, decisions, files and tests across turns", () => {
  let rec = updateRecord(null, {
    q: "Fix auth",
    role: "chat",
    text: "- Use OAuth PKCE\n1. Update login\n2. Add test",
    steps: [{ title: "Reading file", detail: "src/auth.mjs" }],
  });
  rec = updateRecord(rec, {
    q: "Fix auth",
    role: "code",
    text: "Implemented PKCE",
    steps: [
      { title: "File changed", detail: "src/auth.mjs" },
      { title: "Running command", detail: "npm test" },
    ],
  });
  const text = formatRecord(rec, "Node 22 only");
  assert.match(text, /Objective: Fix auth/);
  assert.match(text, /Constraints: Node 22 only/);
  assert.match(text, /Use OAuth PKCE/);
  assert.match(text, /Files inspected: src\/auth\.mjs/);
  assert.match(text, /Files changed: src\/auth\.mjs/);
  assert.match(text, /Tests: npm test/);
});
test("scoped permissions isolate task, session and exact-command approvals", async () => {
  const { permission } = await import("../src/agents/interaction.mjs");
  let saved = 0;
  const db = { approvals: [] };
  const guard = createPermissionGuard(db, () => saved++);
  const taskRules = new Set();
  const key = permissionKey("Bash", { command: "npm test" });
  assert.equal(key, "cmd:npm test");
  assert.equal(
    permissionKey("Edit", { input: { file_path: "src/a.js" } }),
    "files:src/a.js",
  );
  assert.equal(
    permissionKey("edit", {
      locations: [{ path: "src/b.js" }],
      rawInput: { TargetFile: "src/b.js" },
    }),
    "files:src/b.js",
  );
  assert.notEqual(
    permissionKey("Edit", { input: { file_path: "src/a.js" } }),
    permissionKey("Edit", { input: { file_path: ".env" } }),
  );
  assert.equal(
    await permission(async () => 2, "Bash", { command: "npm test" }, { guard, taskRules }),
    true,
  );
  assert.equal(guard.isAllowed(key, taskRules), true);
  assert.equal(guard.isAllowed(key, new Set()), false);
  guard.grant(key, "always", taskRules);
  assert.equal(saved, 1);
  assert.equal(guard.isAllowed(key, new Set()), true);
  guard.revoke("always", key);
  assert.equal(guard.isAllowed(key, new Set()), false);
});
test("workflow export and import validate schema and round-trip", () => {
  const flows = {
    "audit-fix": [{ a: "claude", model: "sonnet", instruction: "Audit", write: false }],
  };
  const json = exportWorkflow(flows, "audit-fix");
  const parsed = parseWorkflowImport(json);
  assert.equal(parsed.name, "audit-fix");
  assert.equal(parsed.steps[0].a, "claude");
  assert.throws(() => parseWorkflowImport('{"name":"Bad Name","steps":[]}'));
});
test("parallel runs agents in isolated git worktrees and cleans up", async () => {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), "tria-par-"));
  const git = (...args) =>
    execFileSync("git", args, { cwd, encoding: "utf8" }).trim();
  try {
    git("init", "-q");
    git("config","core.autocrlf","false");
    git("config", "user.email", "test@example.org");
    git("config", "user.name", "Test");
    fs.writeFileSync(path.join(cwd, "app.txt"), "base\n");
    git("add", "app.txt");
    git("commit", "-qm", "init");
    const res = await runParallel({
      task: "Edit app.txt",
      access: "auto",
      agents: ["claude", "codex"],
      cwd,
      signal: new AbortController().signal,
      execute: async (a, m, p, f, sig, st, role, opts) => {
        assert.equal(opts.mode, "auto");
        fs.writeFileSync(path.join(opts.cwd, "app.txt"), a + "\n");
        fs.writeFileSync(path.join(opts.cwd, "extra.txt"), "new file  \n");
        if (a === "claude") {
          git("-C", opts.cwd, "add", ".");
          git("-C", opts.cwd, "commit", "-qm", "worktree result");
        }
        return { a, text: "done " + a };
      },
    });
    assert.equal(res.ok.length, 2);
    assert.equal(fs.readFileSync(path.join(cwd, "app.txt"), "utf8"), "base\n");
    res.apply(res.ok[0].diff);
    assert.equal(fs.readFileSync(path.join(cwd,"extra.txt"),"utf8"),"new file  \n");
    assert.equal(fs.readFileSync(path.join(cwd, "app.txt"), "utf8"), "claude\n");
    const reviews = await runParallel({
      cwd, task: "Check", access: "edits", agents: ["qa", "audit"],
      team: {
        qa: {a:"codex",model:"small",instruction:"Test",write:false},
        audit: {a:"codex",model:"large",instruction:"Review",write:false},
      },
      signal: new AbortController().signal,
      execute: async (a, model, prompt, f, sig, st, role, opts) => {
        assert.equal(a,"codex");
        assert.equal(opts.mode,"plan");
        assert.equal(role,"review");
        assert.ok(prompt.startsWith(model === "small" ? "Test" : "Review"));
        fs.writeFileSync(path.join(opts.cwd,"app.txt"),"unexpected");
        return {text:model};
      },
    });
    assert.deepEqual(reviews.ok.map(r => [r.a,r.res.text,r.diff]), [["qa","small",""],["audit","large",""]]);
    const plan = await runParallel({
      task: "Inspect app.txt",
      agents: ["codex"],
      access: "plan",
      cwd,
      signal: new AbortController().signal,
      execute: async (a, m, p, f, sig, st, role, opts) => {
        assert.equal(opts.mode, "plan");
        assert.equal(role, "review");
        fs.writeFileSync(path.join(opts.cwd,"app.txt"),"unexpected");
        return { text: "read" };
      },
    });
    assert.equal(plan.ok.length, 1);
    assert.equal(plan.ok[0].diff, "");
    assert.equal(fs.readFileSync(path.join(cwd,"app.txt"),"utf8"),"claude\n");
    assert.throws(() => plan.apply(res.ok[0].diff), /Plan mode/);
    assert.equal(git("worktree", "list").split("\n").length, 1);
  } finally {
    fs.rmSync(cwd, { recursive: true, force: true });
  }
});
test("readCommand allows safe inspection commands and rejects chains or unsafe find flags", async () => {
  const { readCommand } = await import("../src/agents/interaction.mjs");
  for (const ok of [
    "ls",
    "ls -la src/",
    "cat package.json",
    "git status",
    "git diff HEAD",
    "find src -maxdepth 2",
    "tree -L 3",
    "which node",
    "ctags -x --sort=no src/",
    "git branch -a",
    "git tag -l",
    "sort input.txt",
  ])
    assert.equal(readCommand(ok), true, ok);
  for (const bad of [
    "ls && rm -rf /",
    "find . -delete",
    "find . -exec sh {} ;",
    "git commit -m x",
    "git branch new-branch",
    "git tag new-tag",
    "tree -o report.txt",
    "uniq input.txt result.txt",
    "./scripts/ls",
    "git branch -D main",
    "git tag -d v1",
    "git tag -a v1 -m msg",
    "sort -o out.txt in.txt",
    "sort --output=out.txt in.txt",
    "sort --compress-program=sh in.txt",
    "ag --pager=sh foo",
    "bat --pager=sh foo",
    "git diff --output=out.txt",
    "git diff --ext-diff",
    "git grep -O sh foo",
    "ctags -x -f out.tags",
    "ctags -x -oout.tags",
    "cat a > b",
    "ls || rm -rf /",
    "rg foo | sh",
  ])
    assert.equal(readCommand(bad), false, bad);
});
test("quota bars reflect actual reported windows and remaining fractions", async () => {
  const { quotaReport, usageReport } = await import("../src/core/usage.mjs");
  const out = quotaReport("agy", {command:{data:{groups:[{
    name:"Gemini Models", buckets:[
      {window:"weekly",remaining_fraction:0.428327,reset_time:"2026-12-22T07:40:04Z"},
      {window:"daily",remaining_fraction:null}
    ]
  }]}}});
  assert.match(out,/Weekly +\[█+░+\] 42.8% left · resets/);
  assert.doesNotMatch(out,/Daily/);
  const codex = quotaReport("codex", {rateLimits:{
    primary:{windowDurationMins:300,usedPercent:100},
    secondary:{windowDurationMins:10080,usedPercent:0}
  }});
  assert.match(codex,/5h +\[░+\] 0% left/);
  assert.match(codex,/Weekly +\[█+\] 100% left/);
  const session = {turns:[{a:"agy",role:"chat",usage:{input_tokens:10,output_tokens:20,context_used:50,context_limit:200}}]};
  const local = usageReport(session,[session],100);
  assert.match(local,/Budget .*70% left/);
  assert.match(local,/Context .*75% left/);
});
test("audit security guards strip secrets, block ignored reads/links, and harden sandbox", async () => {
  const { readCommand } = await import("../src/agents/interaction.mjs");
  assert.equal(readCommand("cat .env"), false);
  assert.equal(readCommand("cat .e*"), false);
  assert.equal(readCommand("head .en?"), false);
  assert.equal(readCommand("cat ~/.ssh/id_rsa"), false);
  assert.equal(readCommand("rg secret .env"), false);
  assert.equal(readCommand("git show HEAD -- .env"), false);
  assert.equal(readCommand("git show HEAD:.env"), false);
  assert.equal(readCommand("git show :0:.env"), false);
  assert.equal(readCommand("git grep -f.env foo"), false);
  assert.equal(readCommand("sort --files0-from=.env"), false);
  assert.equal(readCommand("sort --files0-from .env"), false);
  assert.equal(readCommand("find .env -type f"), false);
  assert.equal(readCommand("find src -name '*.mjs'"), true);
  assert.equal(readCommand("node --check .env"), false);
  assert.equal(readCommand("ctags -x .env"), false);

  const prev = {
    GITHUB_TOKEN: process.env.GITHUB_TOKEN,
    AWS_SECRET_ACCESS_KEY: process.env.AWS_SECRET_ACCESS_KEY,
    NPM_TOKEN: process.env.NPM_TOKEN,
    DATABASE_URL: process.env.DATABASE_URL,
  };
  process.env.GITHUB_TOKEN = "ghp_test";
  process.env.AWS_SECRET_ACCESS_KEY = "aws_test";
  process.env.NPM_TOKEN = "npm_test";
  process.env.DATABASE_URL = "postgres://test";
  try {
    const cleaned = envFor("claude");
    assert.equal(cleaned.GITHUB_TOKEN, undefined);
    assert.equal(cleaned.AWS_SECRET_ACCESS_KEY, undefined);
    assert.equal(cleaned.NPM_TOKEN, undefined);
    assert.equal(cleaned.DATABASE_URL, undefined);
  } finally {
    for (const [k, v] of Object.entries(prev)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  }

  const { launch } = await import("../src/agents/activity.mjs");
  const [cmd, args] = launch("agy", ["acp"], "plan", "darwin", process.cwd());
  assert.equal(cmd, "/usr/bin/sandbox-exec");
  assert.match(args[1], /\.ssh/);
  assert.match(args[1], /\.aws/);
  assert.match(args[1], /\.gnupg/);
  assert.match(args[1], /\.tria-cli/);

  const { existingFile } = await import("../src/ui/links.mjs");
  const secretFile = path.join(process.cwd(), ".env");
  const secretLink = path.join(process.cwd(), "env-link.txt");
  fs.writeFileSync(secretFile, "SECRET=1\n");
  if(process.platform!=="win32") fs.symlinkSync(secretFile, secretLink);
  try {
    assert.equal(existingFile(secretFile), undefined);
    if(process.platform!=="win32") assert.equal(existingFile(secretLink), undefined);
  } finally {
    fs.rmSync(secretLink, { force: true });
    fs.rmSync(secretFile, { force: true });
  }
});

test("Parallel schedules heavy overlapping jobs first and transfers incremental patches", async () => {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), "tria-schedule-"));
  const git = (...args) => execFileSync("git", args, {cwd,encoding:"utf8"});
  try {
    git("init","-q");
    git("config","core.autocrlf","false");
    fs.mkdirSync(path.join(cwd,"src"));
    const file = "src/work.txt";
    fs.writeFileSync(path.join(cwd,file),"base\n");
    git("add",".");
    git("-c","user.email=test@example.org","-c","user.name=Test","commit","-qm","init");
    const team = {
      light:{a:"claude",task:"finish",instruction:"",paths:[file],write:true,weight:0,model:"model2",effort:"high"},
      heavy:{a:"codex",task:"start",instruction:"",paths:["src"],write:true,weight:2,model:"model1"},
      docs:{a:"codex",task:"docs",instruction:"",paths:["README.md"],write:true,weight:1},
    };
    const started=[];
    const result = await runParallel({
      task:"batch",team,agents:Object.keys(team),access:"edits",cwd,
      signal:new AbortController().signal,
      execute:async(a,m,p,f,sig,st,role,opts)=>{
        const job=p.trim().split("\n")[0];
        started.push(job);
        const target=path.join(opts.cwd,file);
        if(job==="finish"){
          assert.equal(a,"claude");
          assert.equal(m,"model2");
          assert.equal(opts.effort,"high");
          assert.equal(fs.readFileSync(target,"utf8"),"start\n");
        }
        if(job==="docs")fs.writeFileSync(path.join(opts.cwd,"README.md"),"docs\n");
        else fs.writeFileSync(target,job+"\n");
        return {text:job};
      },
    });
    assert.deepEqual(result.failed,[]);
    assert.deepEqual(started,["start","docs","finish"]);
    assert.deepEqual(result.ok[2].wait,["heavy"]);
    assert.match(result.ok[2].diff,/-start/);
    assert.equal(fs.readFileSync(path.join(cwd,file),"utf8"),"base\n");
    for(const r of result.ok)result.apply(r.diff);
    assert.equal(fs.readFileSync(path.join(cwd,file),"utf8"),"finish\n");
    assert.equal(fs.readFileSync(path.join(cwd,"README.md"),"utf8"),"docs\n");
  } finally {fs.rmSync(cwd,{recursive:true,force:true})}
});

import { authenticate } from "../src/agents/setup.mjs";
test("Antigravity prefers login, checks an existing session on cancellation and supports older ACP", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "tria-login-"));
  const previous = process.env.PATH;
  try {
    process.env.PATH = dir + path.delimiter + previous;
    const fake = (script) => fixtureProgram(path.join(dir, "agy"), `
      const cmd = process.argv.slice(2).join(" ");
      ${script}
      process.exit(7);
    `);
    const modern = `
      if (cmd === "--help") { console.log("  login  Sign in"); process.exit(0); }
      if (cmd === "login --help") { console.log("--status"); process.exit(0); }
    `;
    fake(modern + 'if (cmd === "login") process.exit(0);');
    authenticate("agy");
    fake(modern + 'if (cmd === "login --status") process.exit(0);');
    assert.throws(() => authenticate("agy"), /exit 7.*still signed in/);
    fake(modern);
    assert.throws(() => authenticate("agy"), /exit 7.*Run agy login/);
    fake(`
      if (cmd === "acp --help") { console.log("--login"); process.exit(0); }
      if (cmd === "acp --login") process.exit(0);
    `);
    authenticate("agy");
  } finally {
    process.env.PATH = previous;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("audit fixes: staged media, unset PATH, sandbox project secrets, updateInstall", async () => {
  const { hasBlockedPath } = await import("../src/agents/interaction.mjs");
  const tmpDir = path.join(process.cwd(), ".tria", "tmp");
  fs.mkdirSync(tmpDir, { recursive: true });
  const staged = path.join(tmpDir, "tria-paste-00000000-0000-0000-0000-000000000001.png");
  const other = path.join(tmpDir, "secret.txt");
  fs.writeFileSync(staged, "png");
  fs.writeFileSync(other, "txt");
  try {
    assert.equal(hasBlockedPath({ Path: staged }), false);
    assert.equal(hasBlockedPath({ Path: other }), true);
  } finally {
    fs.rmSync(staged, { force: true });
    fs.rmSync(other, { force: true });
  }

  const { includeLocalProviders } = await import("../src/agents/providers.mjs");
  const prevPath = process.env.PATH;
  delete process.env.PATH;
  try {
    assert.doesNotThrow(() => includeLocalProviders());
    assert.ok(process.env.PATH.includes("tria-providers"));
  } finally {
    if (prevPath === undefined) delete process.env.PATH;
    else process.env.PATH = prevPath;
  }

  const { launch } = await import("../src/agents/activity.mjs");
  const [, args] = launch("agy", ["acp"], "plan", "darwin", process.cwd());
  assert.match(args[1], /\\\.env/);
  assert.match(args[1], /\\\.\(key\|pem\)/);

  const { updateInstall } = await import("../src/core/update.mjs");
  const fakeDir = fs.mkdtempSync(path.join(os.tmpdir(), "tria-upd-"));
  fs.writeFileSync(path.join(fakeDir, "package.json"), JSON.stringify({ name: "not-tria", version: "1.0.0" }));
  try {
    await assert.rejects(() => updateInstall(fakeDir, async () => 1), /extracted Tria release/);
  } finally {
    fs.rmSync(fakeDir, { recursive: true, force: true });
  }
});

test("desktop provider totals include Claude, idle and historical providers",()=>{
  const at=Date.now();
  const sessions=[{turns:[
    {at,a:"claude",usage:{input_tokens:60,output_tokens:10,cache_read_input_tokens:9}},
    {at,a:"agy",usage:{total_tokens:30}},
    {at,a:"claude"},{at:at-9*86400000,a:"codex",usage:{total_tokens:60}}
  ]}];
  const rows=providerUsage(sessions,["claude","codex"],new Date(at));
  assert.deepEqual(rows.map(r=>[r.a,r.seven,r.missing]),[["claude",70,1],["agy",30,0],["codex",0,0]]);
  assert.equal(rows[0].cache,9);
});

test("custom exclusion lists replace generated defaults but preserve private paths",async()=>{
  const {exclusionSettings,ignoreHeader}=await import("../src/core/project.mjs");
  const cwd=process.cwd(),dir=fs.mkdtempSync(path.join(os.tmpdir(),"tria-exclude-"));
  try {
    process.chdir(dir);
    exclude("archive/");
    assert.match(exclusionSettings().content,/node_modules/);
    assert.equal(policy().blocked("archive/data"),true);
    fs.writeFileSync(".triaignore",ignoreHeader+"\nprivate/\n!.env");
    assert.equal(policy().blocked("node_modules/pkg"),false);
    assert.equal(policy().blocked("private/data"),true);
    assert.equal(policy().blocked(".env"),true);
    assert.equal(policy().blocked(".ssh/config"),true);
  } finally {
    process.chdir(cwd);
    fs.rmSync(dir,{recursive:true,force:true});
  }
});
