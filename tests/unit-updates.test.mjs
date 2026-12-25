import test from "node:test";
import assert from "node:assert/strict";
import { diffCounts, groupActivitySteps } from "../src/core/activity-group.mjs";
import { configureApi, disconnectApi, apiTurn } from "../src/agents/api.mjs";
import { geminiAcpArgs } from "../src/agents/gemini-turn.mjs";
import { acpArgs } from "../src/agents/agy-turn.mjs";

test("groupActivitySteps collapses consecutive reads and thinking and counts edit lines", () => {
  const groups = groupActivitySteps([
    { title: "Reading file", detail: "a.js" },
    { title: "Searching", detail: "foo" },
    { title: "Reading file", detail: "b.js" },
    { title: "Thinking", detail: "step 1" },
    { title: "Thinking", detail: "step 2" },
    { title: "Edited", detail: "checkout.spec.ts" },
    {
      title: "Editing file",
      detail: "src/app.js",
      lines: ["--- a", "+++ b", "+one", "+two", "-old"],
    },
    { title: "Running command", detail: "npm test" },
  ]);

  assert.equal(groups.length, 5);
  assert.equal(groups[0].kind, "read");
  assert.equal(groups[0].items.length, 3);
  assert.equal(groups[1].kind, "think");
  assert.equal(groups[1].items.length, 2);
  assert.equal(groups[2].kind, "other");
  assert.equal(groups[3].kind, "edit");
  assert.deepEqual(groups[3].counts, { added: 2, removed: 1 });
  assert.equal(groups[4].kind, "run");
  assert.deepEqual(diffCounts(["+++ b", "+a", "--- a", "-b", " ctx"]), {
    added: 1,
    removed: 1,
  });
});

test("geminiAcpArgs and acpArgs build expected flags", () => {
  assert.deepEqual(geminiAcpArgs("gemini-2.5-pro", "full"), [
    "--experimental-acp",
    "--model",
    "gemini-2.5-pro",
    "--yolo",
  ]);
  assert.deepEqual(geminiAcpArgs("", "plan"), ["--experimental-acp"]);
  assert.deepEqual(acpArgs("edits", true), [
    "acp",
    "--stdio",
    "--include-default-customizations=false",
    "--mode",
    "accept-edits",
  ]);
});

test("apiTurn enforces localOnly on remote hosts", async () => {
  configureApi({
    base: "https://api.example.com/v1",
    model: "gpt-test",
    key: "sk-test-key",
  });
  try {
    await assert.rejects(
      () =>
        apiTurn("gpt-test", "hi", [], new AbortController().signal, {
          mode: "plan",
          localOnly: true,
          ask: async () => 1,
        }),
      /Local-only privacy mode blocks remote API requests/,
    );
  } finally {
    disconnectApi();
  }
});

test("apiTurn handles ask_user tool loop and HTTP 400 tools fallback", async () => {
  const realFetch = globalThis.fetch;
  configureApi({
    base: "http://127.0.0.1:11434/v1",
    model: "local-test",
    key: "",
  });

  let callCount = 0;
  const payloads = [];
  globalThis.fetch = async (_url, init) => {
    const body = JSON.parse(init.body);
    payloads.push(body);
    callCount++;
    if (callCount === 1) {
      return new Response(JSON.stringify({ error: { message: "does not support tools" } }), {
        status: 400,
      });
    }
    return new Response(
      JSON.stringify({
        choices: [{ message: { content: "Fallback worked" }, finish_reason: "stop" }],
        usage: { prompt_tokens: 10, completion_tokens: 4, total_tokens: 14 },
      }),
      { status: 200 },
    );
  };

  try {
    const res = await apiTurn("local-test", "hello", [], new AbortController().signal, {
      mode: "plan",
      localOnly: true,
      ask: async () => 1,
    });
    assert.equal(res.text, "Fallback worked");
    assert.ok(payloads[0].tools);
    assert.equal(payloads[1].tools, undefined);
  } finally {
    globalThis.fetch = realFetch;
    disconnectApi();
  }

  configureApi({
    base: "http://127.0.0.1:11434/v1",
    model: "local-test",
    key: "",
  });
  let round = 0;
  globalThis.fetch = async () => {
    round++;
    if (round === 1) {
      return new Response(
        JSON.stringify({
          choices: [
            {
              finish_reason: "tool_calls",
              message: {
                content: "",
                tool_calls: [
                  {
                    id: "call_1",
                    type: "function",
                    function: {
                      name: "ask_user",
                      arguments: JSON.stringify({
                        questions: [
                          {
                            question: "Pick framework",
                            options: [{ label: "Vitest" }, { label: "Node test" }],
                          },
                        ],
                      }),
                    },
                  },
                ],
              },
            },
          ],
        }),
        { status: 200 },
      );
    }
    return new Response(
      JSON.stringify({
        choices: [{ message: { content: "Using Node test" }, finish_reason: "stop" }],
        usage: { prompt_tokens: 20, completion_tokens: 5, total_tokens: 25 },
      }),
      { status: 200 },
    );
  };
  try {
    let askStep = 0;
    const res = await apiTurn("local-test", "setup tests", [], new AbortController().signal, {
      mode: "plan",
      ask: async () => {
        askStep++;
        return 1; // 1 = "Send once", then 1 = second option ("Node test")
      },
    });
    assert.equal(askStep, 2);
    assert.equal(res.text, "Using Node test");
  } finally {
    globalThis.fetch = realFetch;
    disconnectApi();
  }
});
