import { envFor } from "./profiles.mjs";
import { spawn } from "../core/process.mjs";
import { stopGroup } from "../core/controls.mjs";
import { createInterface } from "node:readline";
export function account(method, signal) {
  return new Promise((resolve, reject) => {
    const p = spawn("codex", ["app-server"], {
      signal,
      detached: process.platform !== "win32",
      env: envFor("codex"),
      stdio: ["pipe", "pipe", "pipe"],
    });
    let error = "";
    let settled = false;
    p.stderr.on("data", (x) => (error = (error + x).slice(-2000)));
    const timer = setTimeout(() => done(null, "Codex timed out"), 12000);
    const rl = createInterface({ input: p.stdout });
    function done(result, err) {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      rl.close();
      stopGroup(p);
      err ? reject(Error(err)) : resolve(result);
    }
    p.on("error", (e) => done(null, e.message));
    p.on("exit", () =>
      done(
        null,
        error.includes("sqlite")
          ? "Codex cannot open its local database."
          : "Codex closed before replying.",
      ),
    );
    p.stdin.on("error", () => {});
    const send = (o) => p.stdin.write(JSON.stringify(o) + "\n");
    rl.on("line", (line) => {
      let o;
      try {
        o = JSON.parse(line);
      } catch {
        return;
      }
      if (o.id === 1 && !o.error) {
        send({ method: "initialized" });
        send({ method, id: 2, params: {} });
      } else if (o.id === 2 || o.error) done(o.result, o.error?.message);
    });
    send({
      method: "initialize",
      id: 1,
      params: {
        clientInfo: {
          name: "tria_cli",
          title: "Tria",
          version: "0.8.0-beta.2",
        },
      },
    });
  });
}
