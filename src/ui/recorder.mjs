import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { spawn, spawnSync } from "node:child_process";
import { resolveTool } from "../core/process.mjs";
import { liveWhisper } from "./whisper.mjs";

export function captureArgs(platform, device, listing = "") {
  let source;
  if (platform === "win32") {
    const mic = device || listing.match(/"([^"\r\n]+)"\s*\(audio\)/i)?.[1];
    if (!mic)
      throw Error(
        "No DirectShow microphone found. Set TRIA_MIC to your microphone name.",
      );
    source = ["-f", "dshow", "-i", "audio=" + mic];
  } else {
    source = [
      "-f",
      device?.startsWith("alsa:") ? "alsa" : "pulse",
      "-i",
      device?.replace(/^alsa:/, "") || "default",
    ];
  }
  return [
    "-hide_banner",
    "-loglevel",
    "error",
    ...source,
    "-ac",
    "1",
    "-ar",
    "16000",
    "-f",
    "s16le",
    "pipe:1",
  ];
}
export function recordWhisper(
  config,
  status,
  onFrame,
  start = spawn,
  decode = liveWhisper,
) {
  if (!config)
    throw Error("Install whisper-cli and set TRIA_WHISPER_MODEL. See /voice.");
  const ffmpeg = resolveTool("ffmpeg")?.[0];
  if (!ffmpeg) throw Error("Install FFmpeg on PATH to record with Whisper.");
  const device = process.env.TRIA_MIC;
  const listing =
    process.platform === "win32" && !device
      ? spawnSync(
          ffmpeg,
          [
            "-hide_banner",
            "-list_devices",
            "true",
            "-f",
            "dshow",
            "-i",
            "dummy",
          ],
          { windowsHide: true, timeout: 5000, encoding: "utf8" },
        ).stderr
      : "";
  const args = captureArgs(process.platform, device, listing || "");
  return captureStream(
    config,
    status,
    onFrame,
    start(ffmpeg, args, { windowsHide: true, stdio: "pipe" }),
    decode,
  );
}
export function captureStream(
  config,
  status,
  onFrame,
  child,
  decode = liveWhisper,
) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "tria-record-"));
  const abort = new AbortController();
  let cancelled = false,
    finishing = false,
    timeout,
    carry = Buffer.alloc(0),
    error = "";
  const preview = decode(config, dir, (partial) => {
    if (!cancelled) onFrame({ partial });
  });
  child.stdin.on("error", () => {});
  child.stderr.on("data", (b) => {
    error = (error + b).slice(-500);
  });
  child.stdout.on("data", (b) => {
    if (cancelled) return;
    const pcm = carry.length ? Buffer.concat([carry, b]) : b;
    const end = pcm.length - (pcm.length % 2);
    carry = pcm.subarray(end);
    let peak = 0;
    for (let i = 0; i < end; i += 2)
      peak = Math.max(peak, Math.abs(pcm.readInt16LE(i)));
    const level = Math.min(1, peak / 12000);
    preview.push(pcm.subarray(0, end));
    preview.meter(level);
    if (!finishing) onFrame({ level });
  });
  status("Whisper");
  onFrame({ language: config.language });
  const limit = setTimeout(finish, 120000);
  limit.unref();
  const result = new Promise((resolve, reject) => {
    child.once("error", reject);
    child.once("close", (code) => {
      clearTimeout(timeout);
      clearTimeout(limit);
      if (cancelled) return resolve("");
      if (!finishing || code !== 0)
        return reject(
          Error(
            "Microphone capture stopped. Check FFmpeg and TRIA_MIC. " + error,
          ),
        );
      status("Whisper · Transcribing locally");
      resolve(preview.finish(abort.signal));
    });
  })
    .catch((e) => {
      if (cancelled) return "";
      throw e;
    })
    .finally(async () => {
      clearTimeout(timeout);
      clearTimeout(limit);
      await preview.stop();
      fs.rmSync(dir, { force: true, recursive: true, maxRetries: 3 });
    });
  function finish() {
    if (finishing || cancelled) return;
    finishing = true;
    status("Transcribing");
    child.stdin.end("q\n");
    timeout = setTimeout(() => child.kill(), 4000);
    timeout.unref();
  }
  return {
    result,
    finish,
    cancel() {
      cancelled = true;
      abort.abort();
      void preview.stop();
      if (child.exitCode === null) child.kill();
    },
  };
}
