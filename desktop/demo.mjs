import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createInterface } from "node:readline";
import { setTimeout as delay } from "node:timers/promises";
import { runWorkflow } from "../src/core/workflow.mjs";
import { policy } from "../src/core/project.mjs";
import { tokens } from "../src/core/usage.mjs";
import { redact } from "../src/core/tools.mjs";
const root = fs.mkdtempSync(path.join(os.tmpdir(), "tria-demo-"));
process.chdir(root);
fs.writeFileSync("auth.ts", 'export const providers = ["email"];\n');
const providers = ["demo"];
let session = { turns: [], notes: "" },
  controller,
  pending,
  seq = 0;
const emit = (type, data = {}) =>
  process.stdout.write(JSON.stringify({ type, seq: ++seq, ...data }) + "\n");
emit("ready", {
  protocol: 1,
  name: "atlas-web",
  demo: true,
  providers,
  defaults: {},
  agent: "demo",
});
function ask(spec) {
  if (pending) return Promise.reject(Error("Another decision is pending."));
  const id = crypto.randomUUID();
  return new Promise((resolve, reject) => {
    pending = { id, resolve, reject, spec };
    emit("approval", {
      id,
      title: spec.title,
      details: spec.details,
      items: spec.items,
      free: spec.free,
    });
  });
}
function stop() {
  controller?.abort();
  pending?.reject(Error("Cancelled"));
  pending = null;
}
async function simulate(a, model, prompt, files, signal, stream, role, opts) {
  opts.onStep({ title: "Reading", detail: "auth.ts" });
  await delay(350, null, { signal });
  let text =
    "The project uses email sign-in. Keep it and add Google to the provider list.";
  if (role === "code" || (role === "chat" && opts.manualCommands)) {
    const before = fs.readFileSync("auth.ts", "utf8").trim();
    text = before.includes("google")
      ? "Google is already listed."
      : "Keep email sign-in and register Google alongside it.\n\n```tria-edit\n" +
        JSON.stringify({
          path: "auth.ts",
          before,
          after: 'export const providers = [\n  "email",\n  "google",\n];',
        }) +
        "\n```";
  }
  if (role === "review") {
    text = fs.readFileSync("auth.ts", "utf8").includes("google")
      ? "Verified that the sample provider list includes email and Google. No OAuth service was contacted."
      : "No Google entry was added. The sample file is unchanged.";
  }
  stream(text);
  return { a, model, text };
}
async function receive(m) {
  if (m.type === "stop") return stop();
  if (m.type === "answer") {
    if (!pending || m.id !== pending.id) return;
    const { spec, resolve } = pending;
    if (
      spec.free
        ? typeof m.value !== "string"
        : !Number.isInteger(m.value) || !spec.items?.[m.value]
    )
      return;
    pending = null;
    resolve(m.value);
    return;
  }
  if (controller) return;
  if (m.type === "new") {
    session = { turns: [], notes: "" };
    emit("new");
    return;
  }
  if (m.type !== "start") return;
  controller = new AbortController();
  try {
    const { agent: a, mode, workflow } = m;
    if (
      !providers.includes(a) ||
      !["manual", "plan"].includes(mode) ||
      !m.text?.trim()
    )
      throw Error("Choose an available CLI and enter a task.");
    if (workflow && mode !== "manual")
      throw Error("Choose Manual for the editing workflow.");
    const model = m.model.trim();
    if (model.startsWith("-") || /[\x00-\x1f]/.test(model))
      throw Error("Invalid model ID");
    const effort = "";
    const steps = (workflow ? ["plan", "code", "review"] : ["chat"]).map(
      (role) => ({ a, model, role, effort }),
    );
    await runWorkflow({
      q: m.text,
      files: [],
      steps,
      session,
      access: mode,
      guard: policy(),
      signal: controller.signal,
      shared: "",
      execute: simulate,
      available: [],
      ask,

      authorize: async (cli, route) =>
        (await ask({
          title: "Use the configured gateway?",
          details: cli + " will send project context to " + route,
          items: ["Cancel", "Continue"],
        })) === 1,
      checkpoint: async () =>
        (await ask({
          title: "Continue with implementation?",
          items: ["Stop", "Approve plan"],
        })) === 1
          ? "approve"
          : "stop",
      work: (title, permission) => {
        if (title) emit("stage", { title, permission });
      },
      stream: (text) => emit("stream", { text }),
      onStep: (step, replace, index) =>
        emit("activity", { step, replace, index }),
      onNotice: (title, text) => emit("notice", { text: title + " · " + text }),
      onTurn: (turn) => {
        session.turns.push(turn);
        emit("turn", {
          text: turn.text,
          role: turn.role,
          usage: tokens(turn.usage),
        });
      },
    });
  } catch (e) {
    emit("notice", {
      text: controller.signal.aborted
        ? "Stopped. Check for partial changes."
        : redact(e.message),
    });
  } finally {
    pending = null;
    controller = null;
    emit("idle");
  }
}
const input = createInterface({ input: process.stdin });
input.on("line", (line) => {
  try {
    void receive(JSON.parse(line));
  } catch {
    stop();
  }
});
input.on("close", () => {
  stop();
  {
    process.chdir(os.tmpdir());
    fs.rmSync(root, { recursive: true, force: true });
  }
});
