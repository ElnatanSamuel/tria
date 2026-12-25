import { captureArgs, recordWhisper } from "./recorder.mjs";
import { resolveTool } from "../core/process.mjs";
import { spawn, spawnSync } from "node:child_process";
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

function writeWav(chunks, outFile, sampleRate = 16000) {
  const pcm = Buffer.concat(chunks);
  const header = Buffer.alloc(44);
  header.write("RIFF", 0);
  header.writeUInt32LE(36 + pcm.length, 4);
  header.write("WAVE", 8);
  header.write("fmt ", 12);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(1, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(sampleRate * 2, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write("data", 36);
  header.writeUInt32LE(pcm.length, 40);
  fs.writeFileSync(outFile, Buffer.concat([header, pcm]), { mode: 0o600, flag: "wx" });
}

const MAX_PCM_BYTES = 20 * 1024 * 1024;

export function recordAudioClip(
  status,
  onFrame = () => {},
  program = binary,
) {
  const chunks = [];
  let totalBytes = 0;
  let cancelled = false;
  let finishing = false;
  let killTimer;
  let onCap = () => {};
  const pushPcm = (buf) => {
    if (!buf?.length || totalBytes >= MAX_PCM_BYTES) return;
    const slice = totalBytes + buf.length > MAX_PCM_BYTES
      ? buf.subarray(0, MAX_PCM_BYTES - totalBytes)
      : buf;
    chunks.push(slice);
    totalBytes += slice.length;
    if (totalBytes >= MAX_PCM_BYTES) onCap();
  };
  const saveClip = () => {
    if (!totalBytes) throw Error("No audio captured.");
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "tria-rec-"));
    const outFile = path.join(dir, `recording-${crypto.randomUUID().slice(0, 8)}.wav`);
    writeWav(chunks, outFile);
    return outFile;
  };

  if (process.platform === "darwin") {
    if (!fs.existsSync(program))
      throw Error("Rebuild Tria with the Xcode Command Line Tools installed to enable recording.");
    const child = spawn(program, ["--whisper"], { stdio: ["pipe", "pipe", "pipe"] });
    let message = "";
    child.stdin.on("error", () => {});
    child.stderr.resume();
    const lines = createInterface({ input: child.stdout });
    const result = new Promise((resolve, reject) => {
      lines.on("line", (line) => {
        let event;
        try { event = JSON.parse(line); } catch { return; }
        if (cancelled) return;
        if (event.pcm) pushPcm(Buffer.from(event.pcm, "base64"));
        if (event.level !== undefined && !finishing) {
          onFrame({ level: Math.min(1, Math.max(0, Number(event.level) || 0)) });
        }
        if (event.status && !finishing) status("Recording audio");
        if (event.error) message = event.error;
      });
      child.once("error", reject);
      child.once("close", (code) => {
        clearTimeout(killTimer);
        if (cancelled) return resolve("");
        if (message || (code !== 0 && !finishing))
          return reject(Error(message || "Microphone recording failed."));
        try { resolve(saveClip()); } catch (e) { reject(e); }
      });
    });
    const finish = () => {
      if (finishing || cancelled) return;
      finishing = true;
      status("Saving audio");
      child.stdin.end("finish\n");
      killTimer = setTimeout(() => { if (child.exitCode === null) child.kill(); }, 4000);
      killTimer.unref();
    };
    onCap = finish;
    return {
      result,
      finish,
      cancel() {
        cancelled = true;
        clearTimeout(killTimer);
        if (child.exitCode === null) child.kill();
      },
    };
  }

  const ffmpeg = resolveTool("ffmpeg")?.[0];
  if (!ffmpeg) throw Error("Install FFmpeg on PATH to record audio.");
  const device = process.env.TRIA_MIC;
  const listing =
    process.platform === "win32" && !device
      ? spawnSync(ffmpeg, ["-hide_banner", "-list_devices", "true", "-f", "dshow", "-i", "dummy"], {
          windowsHide: true,
          timeout: 5000,
          encoding: "utf8",
        }).stderr
      : "";
  const child = spawn(ffmpeg, captureArgs(process.platform, device, listing || ""), {
    windowsHide: true,
    stdio: "pipe",
  });
  let carry = Buffer.alloc(0);
  let errText = "";
  child.stdin.on("error", () => {});
  child.stderr.on("data", (b) => { errText = (errText + b).slice(-400); });
  child.stdout.on("data", (b) => {
    if (cancelled) return;
    const pcm = carry.length ? Buffer.concat([carry, b]) : b;
    const end = pcm.length - (pcm.length % 2);
    carry = pcm.subarray(end);
    const frameBuf = pcm.subarray(0, end);
    pushPcm(frameBuf);
    let peak = 0;
    for (let i = 0; i < end; i += 2) peak = Math.max(peak, Math.abs(frameBuf.readInt16LE(i)));
    if (!finishing) onFrame({ level: Math.min(1, peak / 12000) });
  });
  status("Recording audio");
  const result = new Promise((resolve, reject) => {
    child.once("error", reject);
    child.once("close", (code) => {
      clearTimeout(killTimer);
      if (cancelled) return resolve("");
      if (!finishing || code !== 0)
        return reject(Error("Microphone capture stopped. Check FFmpeg and TRIA_MIC. " + errText));
      try { resolve(saveClip()); } catch (e) { reject(e); }
    });
  });
  const finish = () => {
    if (finishing || cancelled) return;
    finishing = true;
    status("Saving audio");
    child.stdin.end("q\n");
    killTimer = setTimeout(() => { if (child.exitCode === null) child.kill(); }, 4000);
    killTimer.unref();
  };
  onCap = finish;
  return {
    result,
    finish,
    cancel() {
      cancelled = true;
      clearTimeout(killTimer);
      if (child.exitCode === null) child.kill();
    },
  };
}
