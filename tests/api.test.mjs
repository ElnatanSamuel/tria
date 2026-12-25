import "./test-sandbox.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import { apiInfo, configureApi, disconnectApi } from "../src/agents/api.mjs";
import { runWorkflow } from "../src/core/workflow.mjs";
import {
  installed,
  refreshProviders,
  run,
  models,
} from "../src/agents/engines.mjs";
import { supported } from "../src/agents/interaction.mjs";
import { handleStudioAction } from "../src/ui/studio.mjs";

test("API endpoint rejects insecure URLs, missing remote credentials and redirects", async () => {
  const key = "private-test-value";
  for (const base of [
    "http://example.org",
    "https://a:b@localhost",
    "https://example.org?a=b",
    "file:///tmp/f",
  ])
    assert.throws(() => configureApi({ base, model: "x", key }));
  assert.throws(() =>
    configureApi({ base: "https://example.org", model: "x", key: "" }),
  );
  configureApi({ base: "https://example.org/v1", model: "x", key });
  assert.deepEqual(apiInfo(), { host: "example.org", model: "x" });
  const real = global.fetch;
  let calls = 0;
  try {
    global.fetch = async (url, opts) => {
      calls++;
      assert.equal(opts.redirect, "error");
      assert.equal(opts.headers.Authorization, "Bearer " + key);
      return new Response(key, { status: 401 });
    };
    const request = (allow, mode = "plan") =>
      run(
        "api",
        "",
        "private request",
        [],
        new AbortController().signal,
        () => {},
        "chat",
        { mode, ask: async () => allow },
      );
    await assert.rejects(request(0), /cancelled/);
    await assert.rejects(request(1, "auto"), /Manual/);
    assert.equal(calls, 0);
    await assert.rejects(
      request(1),
      (e) => e.message.includes("401") && !e.message.includes(key),
    );
    assert.equal(calls, 1);
  } finally {
    global.fetch = real;
    disconnectApi();
  }
});

test("API desktop configuration, real loopback workflow, Plan and Manual approval", async (t) => {
  const calls = [];
  const server = http.createServer(async (req, res) => {
    let input = "";
    for await (const chunk of req) input += chunk;
    calls.push({
      url: req.url,
      auth: req.headers.authorization,
      ...JSON.parse(input),
    });
    res.setHeader("Content-Type", "application/json");
    res.end(
      JSON.stringify({
        choices: [
          {
            finish_reason: "stop",
            message: {
              content:
                'Proposal\n```tria-edit\n{"path":"demo.txt","before":null,"after":"ok"}\n```',
            },
          },
        ],
        usage: {
          prompt_tokens: 40,
          completion_tokens: 12,
          total_tokens: 52,
          prompt_tokens_details: { cached_tokens: 20 },
        },
      }),
    );
  });
  await new Promise((resolve, reject) =>
    server.once("error", reject).listen(0, "127.0.0.1", resolve),
  );
  t.after(() => {
    server.close();
    disconnectApi();
    refreshProviders();
  });
  const db = { choices: {} },
    noop = () => {};
  const ctx = {
    db,
    installed,
    agent: "codex",
    redraw: noop,
    emitStudio: noop,
    switchTo: noop,
    emitResult: (r) => assert.ok(r.ok),
  };
  await handleStudioAction(
    {
      action: "api.configure",
      base: "http://127.0.0.1:" + server.address().port + "/v1",
      secret: "fake-key-123",
      model: "test/model",
    },
    ctx,
  );
  assert.ok(installed.includes("api"));
  assert.deepEqual(supported("api"), ["plan", "manual"]);
  assert.deepEqual(await models("api"), ["test/model"]);
  const session = { turns: [], notes: "no shell" };
  for (const access of ["plan", "manual"]) {
    const approvals = [];
    await runWorkflow({
      q: "make demo",
      files: [],
      steps: [{ a: "api", model: "test/model", role: "chat" }],
      session,
      access,
      signal: new AbortController().signal,
      guard: { custom: "" },
      work: noop,
      stream: noop,
      onTurn: (t) => session.turns.push(t),
      ask: async (q) => {
        approvals.push(q);
        return 1;
      },
    });
    assert.equal(approvals.length, access === "plan" ? 1 : 2);
    assert.equal(fs.existsSync("demo.txt"), access === "manual");
  }
  assert.equal(calls.length, 2);
  assert.equal(calls[0].url, "/v1/chat/completions");
  assert.equal(calls[0].auth, "Bearer fake-key-123");
  assert.match(calls[1].messages[0].content, /Manual approval mode/);
  assert.equal(session.turns[0].usage.cached_input_tokens, 20);
  assert.doesNotMatch(JSON.stringify({ db, session }), /fake-key-123/);
  await handleStudioAction({ action: "api.disconnect" }, ctx);
  assert.ok(!installed.includes("api"));
});
