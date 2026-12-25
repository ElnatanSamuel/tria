import { createInterface } from "node:readline/promises";
import { Writable } from "node:stream";
import { configureApi } from "../agents/api.mjs";

export async function setupApi() {
  let hidden = false;
  const output = new Writable({
    write(chunk, _, done) {
      if (!hidden) process.stdout.write(chunk);
      done();
    },
  });
  const input = createInterface({
    input: process.stdin,
    output,
    terminal: true,
    historySize: 0,
  });
  const abort = new AbortController();
  input.on("SIGINT", () => abort.abort());
  const ask = async (q) =>
    (await input.question(q, { signal: abort.signal })).trim();
  try {
    console.log("Chat Completions · This connection lasts until Tria exits.");
    const base = await ask("API base URL (including /v1 if required) › ");
    const model = await ask("Model ID › ");
    process.stdout.write("API key (hidden, optional on loopback) › ");
    hidden = true;
    const key = await ask("");
    configureApi({ base, model, key });
  } finally {
    input.close();
    process.stdout.write("\n");
  }
}
