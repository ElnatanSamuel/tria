// Per-process only. Callers still check permissions, ignore rules and real paths.
// Limit both entry count (including empty files) and retained text.
import fs from "node:fs";

const dirs = new Map(),
  files = new Map();
let bytes = 0,
  entries = 0;
function signature(stat) {
  return [
    stat.dev,
    stat.ino,
    stat.ctimeNs,
    stat.mtimeNs,
    stat.size,
    stat.mode,
  ].join(":");
}
function lookup(cache, name, key) {
  const hit = cache.get(name);
  if (hit?.key !== key) return;
  cache.delete(name);
  cache.set(name, hit);
  return hit.value;
}
export function directory(name) {
  const key = signature(fs.lstatSync(name, { bigint: true }));
  const cached = lookup(dirs, name, key);
  if (cached) return cached;
  const value = fs.readdirSync(name, { withFileTypes: true });
  entries += value.length - (dirs.get(name)?.value.length || 0);
  dirs.set(name, { key, value });
  while (entries > 16000 || dirs.size > 2000) {
    const oldest = dirs.keys().next().value;
    entries -= dirs.get(oldest).value.length;
    dirs.delete(oldest);
  }
  return value;
}
export function indexedText(name, stat) {
  const key = signature(stat);
  const cached = lookup(files, name, key);
  if (cached) return cached;
  const value = fs.readFileSync(name);
  if (value.includes(0) || value.length > 131072) return;
  bytes += value.length - (files.get(name)?.value.length || 0);
  files.set(name, { key, value });
  while (bytes > 8388608 || files.size > 4000) {
    const oldest = files.keys().next().value;
    bytes -= files.get(oldest).value.length;
    files.delete(oldest);
  }
  return value;
}
