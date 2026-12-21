import {resolveTool} from "../core/process.mjs";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";

export function whisperConfig(
  language = process.env.TRIA_WHISPER_LANGUAGE || "en",
) {
  const voiceDir = path.join(os.homedir(), ".tria-cli", "voice");
  const override = process.env.TRIA_WHISPER_MODEL;
  const multilingual = path.join(voiceDir, "ggml-small-q5_1.bin");
  const amharic = path.join(voiceDir, "ggml-amharic.bin");
  const english = path.join(voiceDir, "ggml-small.en-q5_1.bin");
  const model =
    language === "en"
      ? override || (fs.existsSync(english) ? english : multilingual)
      : (language === "am" &&
          (process.env.TRIA_WHISPER_AM_MODEL ||
            (fs.existsSync(amharic) && amharic))) ||
        (override && !/\.en[.-]/i.test(path.basename(override))
          ? override
          : multilingual);
  const cli = [
    process.env.TRIA_WHISPER_CLI,
    resolveTool("whisper-cli")?.[0],
    "/opt/homebrew/bin/whisper-cli",
    "/usr/local/bin/whisper-cli",
    path.join(
      os.homedir(),
      ".tria-cli",
      "voice",
      "whisper-1.9.6",
      "whisper-cli",
    ),
  ].find((p) => p && path.isAbsolute(p) && fs.existsSync(p));
  return cli && path.isAbsolute(model) && fs.existsSync(model)
    ? { cli, model, language }
    : null;
}

export async function transcribeWav(config, wav, signal, previewSeconds) {
  if(signal?.aborted) throw new DOMException("Transcription cancelled","AbortError");
  const { stdout } = await promisify(execFile)(
    config.cli,
    [
      "-m",
      config.model,
      "-f",
      wav,
      // Keep the model's full audio context even for short utterances.
      ...(previewSeconds ? ["-bs", "1", "-bo", "1", "-nf"] : []),
      "-ng",
      "-nt",
      "-np",
      "-l",
      config.language || "en",
    ],
    { signal, timeout: 120000, encoding: "utf8", cwd: os.tmpdir() },
  );
  const transcript = stdout.trim().replace(/\s+/g, " ");
  if (!transcript || /^\[(?:blank_audio|silence)\]$/i.test(transcript))
    throw Error("No speech detected. Check the microphone and try again.");
  return transcript;
}

// The microphone helper supplies mono 16-bit little-endian samples at 16 kHz.
const bytesPerSecond = 32000;
export function waveFile(pcm) {
  const header = Buffer.alloc(44);
  header.write("RIFF", 0);
  header.writeUInt32LE(36 + pcm.length, 4);
  header.write("WAVEfmt ", 8);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(1, 22);
  header.writeUInt32LE(16000, 24);
  header.writeUInt32LE(bytesPerSecond, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write("data", 36);
  header.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([header, pcm]);
}

// Decode one growing phrase at a time. Only commit a prefix after decoding
// through a pause, so slow CPUs never skip audio between successive previews.
export function liveWhisper(config, dir, onPartial, run = transcribeWav) {
  const preview = path.join(dir, "preview.wav"),
    final = path.join(dir, "speech.wav");
  let pcm = Buffer.alloc(122 * bytesPerSecond);
  const previews = new AbortController();
  let length = 0,
    last = 0,
    active = null,
    lastVoice = 0;
  let start = 0,
    committed = "",
    lastCut = 0;
  const cuts = [];
  function push(chunk) {
    const needed = length + chunk.length;
    if (needed > pcm.length) {
      const next = Buffer.alloc(Math.max(pcm.length * 2, needed));
      pcm.copy(next, 0, 0, length);
      pcm = next;
    }
    length += chunk.copy(pcm, length);
  }
  function meter(level) {
    if (previews.signal.aborted) return;
    if (level > 0.12) lastVoice = length;
    // Leave a little silence on both sides. Never split a word on a timer.
    if (
      lastVoice > lastCut &&
      lastVoice - lastCut >= 5 * bytesPerSecond &&
      length - lastVoice >= 0.5 * bytesPerSecond
    ) {
      lastCut = lastVoice + 0.25 * bytesPerSecond;
      cuts.push(lastCut);
    }
    if (
      active ||
      lastVoice <= start ||
      (!cuts.length &&
        (lastVoice <= last || length - last < bytesPerSecond * 0.95))
    )
      return;
    last = length;
    const cut = cuts.shift();
    const end = cut ?? length;
    const clip = pcm.subarray(start, end);
    active = (async () => {
      try {
        await fs.promises.writeFile(preview, waveFile(clip), { mode: 0o600 });
        const text = await run(
          config,
          preview,
          previews.signal,
          cut ? undefined : clip.length / bytesPerSecond,
        );
        if (previews.signal.aborted || !text.trim()) return;
        const transcript = (committed + " " + text).trim();
        if (cut) {
          start = cut;
          committed = transcript;
          last = cut;
        }
        onPartial(transcript);
      } catch {
        // Keep the undecoded audio for the next preview or final pass.
      } finally {
        active = null;
      }
    })();
  }
  async function stop() {
    previews.abort();
    await active;
  }
  return {
    push,
    meter,
    stop,
    async finish(signal) {
      await stop();
      signal.throwIfAborted();
      if (!length || !lastVoice)
        throw Error("No speech detected. Check your microphone and try again.");
      if (committed && lastVoice <= start) return committed;
      await fs.promises.writeFile(
        final,
        waveFile(pcm.subarray(start, length)),
        {
          mode: 0o600,
        },
      );
      try {
        const tail = await run(config, final, signal);
        return (committed + " " + tail).trim();
      } catch (error) {
        // A brief or quiet tail can fail in isolation. Retry with the full take.
        if (!committed || signal.aborted) throw error;
        await fs.promises.writeFile(final, waveFile(pcm.subarray(0, length)), {
          mode: 0o600,
        });
        return run(config, final, signal);
      }
    },
  };
}
