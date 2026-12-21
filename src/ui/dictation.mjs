import { recordWhisper } from "./recorder.mjs";
import { spawn } from "node:child_process";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { liveWhisper, whisperConfig } from "./whisper.mjs";

const binary = fileURLToPath(
  new URL("../Tria Dictation.app/Contents/MacOS/TriaVoice", import.meta.url),
);
export function appendTranscript(draft, text) {
  const clean = text.replace(/[\x00-\x1f\x7f-\x9f]+/g, " ").trim();
  return clean
    ? draft + (draft && !/\s$/.test(draft) ? " " : "") + clean
    : draft;
}
export function dictate(
  status,
  program = binary,
  engine = "auto",
  onFrame = () => {},
  language,
) {
  if (program === binary && process.platform !== "darwin")
    return recordWhisper(whisperConfig(language), status, onFrame);
  if (!fs.existsSync(program))
    throw Error(
      "Rebuild Tria with the Xcode Command Line Tools installed to enable dictation.",
    );
  const config =
    program === binary && engine !== "apple" ? whisperConfig(language) : null;
  if (
    (language || process.env.TRIA_WHISPER_LANGUAGE) === "am" &&
    engine !== "apple" &&
    !config
  )
    throw Error(
      "Amharic requires a compatible Whisper model. Choose /voice for setup.",
    );
  if (engine === "whisper" && !config)
    throw Error("Whisper needs whisper-cli and a local model. See /voice.");
  const abort = new AbortController();
  const dir = config
    ? fs.mkdtempSync(path.join(os.tmpdir(), "tria-voice-"))
    : null;
  const preview =
    config && liveWhisper(config, dir, (text) => onFrame({ partial: text }));
  let recorded = false;
  const child = spawn(program, config ? ["--whisper"] : [], {
    stdio: ["pipe", "pipe", "pipe"],
  });
  let message = "",
    text = "",
    cancelled = false,
    finishing = false;
  child.stdin.on("error", () => {});
  child.stderr.resume();
  const lines = createInterface({ input: child.stdout });
  const result = new Promise((resolve, reject) => {
    lines.on("line", (line) => {
      let event;
      try {
        event = JSON.parse(line);
      } catch {
        return;
      }
      if (cancelled) return;
      if (event.pcm && preview) preview.push(Buffer.from(event.pcm, "base64"));
      if (event.level !== undefined && !finishing) {
        const level = Math.min(1, Math.max(0, Number(event.level) || 0));
        preview?.meter(level);
        onFrame({ level });
      }
      if (typeof event.partial === "string")
        onFrame({ partial: event.partial });
      if (event.status && !finishing) {
        if (config) onFrame({ language: config.language });
        status(event.status);
      }
      if (event.recorded === "ok") recorded = true;
      if (event.error) message = event.error;
      if (typeof event.text === "string") text = event.text;
    });
    child.once("error", reject);
    child.once("close", (code) => {
      if (cancelled) resolve("");
      else if (message || code !== 0)
        reject(
          Error(
            message ||
              "Dictation stopped. Check microphone and speech permissions in System Settings.",
          ),
        );
      else resolve(text);
    });
  })
    .then(async (text) => {
      if (!config || !recorded || cancelled) return text;
      status("Whisper · Transcribing locally");
      try {
        return await preview.finish(abort.signal);
      } catch (e) {
        if (cancelled) return "";
        throw e;
      }
    })
    .finally(async () => {
      await preview?.stop();
      if (dir) fs.rmSync(dir, { recursive: true, force: true });
    });
  return {
    result,
    finish() {
      if (finishing) return;
      finishing = true;
      void preview?.stop();
      status("Transcribing");
      child.stdin.end("finish\n");
    },
    cancel() {
      cancelled = true;
      void preview?.stop();
      abort.abort();
      if (child.exitCode === null) child.kill();
    },
  };
}
