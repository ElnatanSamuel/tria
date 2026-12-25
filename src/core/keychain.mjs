import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { writeAtomic } from "./write-atomic.mjs";
import { validateBaseUrl } from "../agents/registry.mjs";

const SERVICE = "dev.tria.api-profile";

function profilesFile(home = path.join(os.homedir(), ".tria-cli")) {
  return path.join(home, "api-profiles.json");
}

function readMeta(home) {
  const file = profilesFile(home);
  const st = fs.lstatSync(file, { throwIfNoEntry: false });
  if (!st || !st.isFile() || st.isSymbolicLink()) return [];
  try {
    const data = JSON.parse(fs.readFileSync(file, "utf8"));
    return Array.isArray(data)
      ? data.filter((p) => {
          if (!p || typeof p.name !== "string" || typeof p.baseUrl !== "string") return false;
          try {
            validateBaseUrl(p.baseUrl, { requireAuth: p.auth !== "none" });
            return true;
          } catch {
            return false;
          }
        })
      : [];
  } catch {
    return [];
  }
}

export function listProfiles({ home } = {}) {
  return readMeta(home).map(({ name, baseUrl, model, template, auth, keyEnv }) => ({
    name,
    baseUrl,
    model: model || "",
    template: template || "",
    auth: auth || "api-key",
    keyEnv: keyEnv || "",
  }));
}

export function saveProfile(
  { name, baseUrl, model = "", template = "", auth = "api-key", keyEnv = "" },
  { home } = {},
) {
  const cleanName = String(name || "").trim();
  if (!/^[a-zA-Z0-9._-]{1,64}$/.test(cleanName))
    throw Error("Profile name must use letters, numbers, '.', '_' or '-'.");
  const cleanUrl = validateBaseUrl(baseUrl, { requireAuth: auth !== "none" });
  const cleanEnv = String(keyEnv || "").trim();
  if (cleanEnv && !/^[A-Z_][A-Z0-9_]{0,63}$/.test(cleanEnv))
    throw Error("Environment variable name must use A–Z, 0–9, or '_'.");
  const entry = {
    name: cleanName,
    baseUrl: cleanUrl,
    model: String(model || "").trim(),
    template: String(template || "").trim(),
    auth: auth === "none" ? "none" : "api-key",
    keyEnv: cleanEnv,
  };
  const next = readMeta(home).filter((p) => p.name !== cleanName);
  next.push(entry);
  const file = profilesFile(home);
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  // Never store API keys in api-profiles.json.
  writeAtomic(file, JSON.stringify(next, null, 2), 0o600);
  return entry;
}

export function deleteProfile(name, { home, deleteSecret = true } = {}) {
  const next = readMeta(home).filter((p) => p.name !== name);
  const file = profilesFile(home);
  if (fs.existsSync(file)) writeAtomic(file, JSON.stringify(next, null, 2), 0o600);
  if (deleteSecret) {
    try {
      deleteProfileSecret(name);
    } catch {}
  }
  return next;
}

function assertProfileName(name) {
  const clean = String(name || "").trim();
  if (!/^[a-zA-Z0-9._-]{1,64}$/.test(clean))
    throw Error("Profile name must use letters, numbers, '.', '_' or '-'.");
  return clean;
}

export function setProfileSecret(name, secret, run = execFileSync) {
  const cleanName = assertProfileName(name);
  const cleanSecret = String(secret || "");
  if (!cleanSecret) throw Error("API key cannot be empty.");
  if (!/^[!-~]{1,4096}$/.test(cleanSecret))
    throw Error("API key contains invalid characters or is too long.");
  if (process.platform === "darwin") {
    // Use `security -i` over stdin so the API key is never exposed in argv / ps.
    const esc = (v) => `"${String(v).replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;
    const cmd = `add-generic-password -U -s ${esc(SERVICE)} -a ${esc(cleanName)} -w ${esc(cleanSecret)}\n`;
    run("/usr/bin/security", ["-i"], {
      input: cmd,
      stdio: ["pipe", "ignore", "pipe"],
      timeout: 5000,
    });
    return "keychain";
  }
  if (process.platform === "linux") {
    run("secret-tool", ["store", "--label=Tria API Profile", "service", SERVICE, "account", cleanName], {
      input: cleanSecret,
      stdio: ["pipe", "ignore", "pipe"],
      timeout: 5000,
    });
    return "libsecret";
  }
  if (process.platform === "win32") {
    throw Error("Windows Credential Manager read-back is not supported yet. Set the profile's environment variable (keyEnv) instead.");
  }
  throw Error("OS credential store unavailable on this platform.");
}

export function getProfileSecret(name, run = execFileSync) {
  const cleanName = assertProfileName(name);
  if (process.platform === "darwin") {
    return String(
      run("/usr/bin/security", ["find-generic-password", "-s", SERVICE, "-a", cleanName, "-w"], {
        encoding: "utf8",
        stdio: ["ignore", "pipe", "pipe"],
        timeout: 5000,
      }),
    ).replace(/\r?\n$/, "");
  }
  if (process.platform === "linux") {
    return String(
      run("secret-tool", ["lookup", "service", SERVICE, "account", cleanName], {
        encoding: "utf8",
        stdio: ["ignore", "pipe", "pipe"],
        timeout: 5000,
      }),
    ).replace(/\r?\n$/, "");
  }
  throw Error("Reading secret from OS store is not supported on this platform.");
}

export function deleteProfileSecret(name, run = execFileSync) {
  const cleanName = assertProfileName(name);
  if (process.platform === "darwin") {
    run("/usr/bin/security", ["delete-generic-password", "-s", SERVICE, "-a", cleanName], {
      stdio: ["ignore", "ignore", "pipe"],
      timeout: 5000,
    });
  } else if (process.platform === "linux") {
    run("secret-tool", ["clear", "service", SERVICE, "account", cleanName], {
      stdio: ["ignore", "ignore", "pipe"],
      timeout: 5000,
    });
  } else if (process.platform === "win32") {
    run("cmdkey", ["/delete:" + SERVICE + ":" + cleanName], {
      stdio: ["ignore", "ignore", "pipe"],
      timeout: 5000,
    });
  }
}
