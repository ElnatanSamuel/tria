import {createTwoFilesPatch} from "diff";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { setImmediate as nextTick } from "node:timers/promises";
import { indexedText, directory } from "../core/project-index.mjs";
import { policy } from "../core/project.mjs";

export function launch(bin, args, mode, platform = process.platform, cwd) {
  if (mode !== "plan" || platform !== "darwin") return [bin, args];
  // Keep the agent and its local server inside the same write restriction.
  const root = fs.realpathSync(cwd || ".");
  const home = os.homedir();
  const tmp = os.tmpdir();
  const realTmp = fs.existsSync(tmp) ? fs.realpathSync(tmp) : tmp;
  const realHome = fs.existsSync(home) ? fs.realpathSync(home) : home;
  const isAncestor = (parent, child) => {
    const rel = path.relative(parent, child);
    return !rel || (!rel.startsWith("..") && !path.isAbsolute(rel));
  };
  const allowWrite = [...new Set([tmp, realTmp])]
    .map((p) => `(subpath ${JSON.stringify(p)})`)
    .concat([`(literal "/dev/null")`]);
  // Darwin resolves aliases such as /var -> /private/var before checking
  // sandbox paths. Protect both the configured and canonical home paths.
  const secrets = [...new Set([home, realHome])].flatMap(base => [
    ...[".ssh", ".aws", ".gnupg", ".tria-cli", ".codex", ".claude", ".gemini"]
      .map(dir => `(subpath ${JSON.stringify(path.join(base, dir))})`),
    ...[".netrc", ".npmrc"]
      .map(file => `(literal ${JSON.stringify(path.join(base, file))})`),
  ]);
  const gitignorePath = path.join(root, ".gitignore");
  let gitignoreText = "";
  try {
    if (fs.existsSync(gitignorePath)) {
      const stat = fs.lstatSync(gitignorePath);
      if (stat.isFile() && stat.size <= 256000)
        gitignoreText = fs.readFileSync(gitignorePath, "utf8");
    }
  } catch {}
  const rootEsc = root.replace(/[.*+?^${}()|[\]\\"]/g, "\\$&");
  const globToRegex = (pattern) => {
    const hasSlash = pattern.includes("/");
    const clean = pattern.replace(/^\/+|\/+$/g, "");
    if (!clean || /[[\]]/.test(clean)) return "";
    let expr = clean
      .replace(/[.+^${}()|\\"]/g, "\\$&")
      .replace(/\*\*\//g, "(.*/)?")
      .replace(/\*\*/g, ".*")
      .replace(/\*/g, "[^/]*")
      .replace(/\?/g, "[^/]");
    return hasSlash
      ? `(regex #"^${rootEsc}/${expr}(/.*)?$")`
      : `(regex #"^${rootEsc}/(.*/)?${expr}(/.*)?$")`;
  };
  const ignoreRules = [
    ...new Set(
      [gitignoreText, policy().patterns || ""]
        .join("\n")
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter((line) => line && !line.startsWith("#") && !line.startsWith("!"))
        .map((line) => {
          if (/[*?]/.test(line)) return globToRegex(line);
          if (/[[\]]/.test(line)) return "";
          const stripped = line.startsWith("/") ? line.slice(1) : line;
          const clean = stripped.endsWith("/")
            ? stripped.slice(0, -1)
            : stripped;
          const full = path.resolve(root, clean);
          return clean && isAncestor(root, full)
            ? `(subpath ${JSON.stringify(full)})`
            : "";
        })
        .filter(Boolean),
    ),
  ];
  const projectSecrets = [
    ...[".git", ".ssh", ".aws", ".tria-cli", path.join(".tria", "tmp")].map(
      (p) => `(subpath ${JSON.stringify(path.join(root, p))})`,
    ),
    `(regex #"^${rootEsc}/(.*/)?\\.env(\\.[^/]+)?$")`,
    `(regex #"^${rootEsc}/.*\\.(key|pem)$")`,
    ...ignoreRules,
  ];
  const deny = [
    `(subpath ${JSON.stringify(root)})`,
    ...(isAncestor(realHome, realTmp)
      ? []
      : [...new Set([home, realHome])].map((p) => `(subpath ${JSON.stringify(p)})`)),
    ...secrets,
  ];
  // Only the owning provider may access its required runtime files, and never
  // when they resolve inside the workspace. Project write and ignored-path
  // denials stay last so unrelated credentials and project files stay locked.
  const provider = path.basename(bin);
  const runtimeFiles = provider === "agy" ? [
    ["file-read*", ".gemini/antigravity-cli/installation_id"],
    // The Keychain-backed login checks only whether its marker exists.
    ["file-read-metadata", ".gemini/antigravity-unified-session"],
  ] : provider === "gemini" ? [
    ["file-read*", ".gemini/installation_id"],
  ] : [];
  const runtime = runtimeFiles.map(([op, relative]) => {
    const file = path.join(realHome, relative);
    if (isAncestor(root, file)) return "";
    try {
      const stat = fs.lstatSync(file);
      if (!stat.isFile() || stat.nlink !== 1 || fs.realpathSync(file) !== file) return "";
    } catch { return ""; }
    return `(allow ${op} (literal ${JSON.stringify(file)}))`;
  }).join("");
  if (provider !== "claude")
    secrets.push(`(literal ${JSON.stringify(path.join(realHome, ".claude.json"))})`);
  const profile = [
    "(version 1)(allow default)(deny file-write*)",
    `(allow file-write* ${allowWrite.join(" ")})`,
    `(deny file-write* ${deny.join(" ")})`,
    `(deny file-read* ${secrets.join(" ")})`,
    runtime,
    `(deny file-read* ${projectSecrets.join(" ")})`,
  ].join("");
  return [
    "/usr/bin/sandbox-exec",
    [
      "-p",
      profile,
      bin,
      ...(provider === "agy" && args[0] !== "acp" ? ["--no-server"] : []),
      ...args,
    ],
  ];
}

export function preview(diff) {
  return String(diff || "")
    .split("\n")
    .filter((line) => /^[+-]/.test(line) && !/^(--- |\+\+\+ )/.test(line));
}

// Some agy versions emit only a tool name. Compare local text before and
// after writes, including untracked files and projects without Git.
export function watchChanges(report, { snapshot = false, cwd, cooperative = false } = {}) {
  // Synchronous callers still get an immediate baseline. Interactive callers
  // give input and cancellation a chance to run between batches.
  function drain(iterator) {
    while (!iterator.next().done) {}
  }
  async function batched(iterator) {
    let deadline = performance.now() + 6;
    for (const _ of iterator) {
      if (performance.now() < deadline) continue;
      await nextTick();
      deadline = performance.now() + 6;
    }
  }
  const { blocked } = policy();
  const realCwd = fs.realpathSync(cwd || ".");
  const abs = (p) => path.resolve(realCwd, p);
  const files = new Map(),
    stamps = new Map();
  let budget = 8 * 1024 * 1024,
    remaining = 3000;
  function read(file) {
    try {
      if (
        blocked(file) ||
        fs.realpathSync(abs(file)) !== path.join(realCwd, file)
      )
        return;
      const stat = fs.lstatSync(abs(file), { bigint: true });
      if (!stat.isFile() || stat.size > 128 * 1024) return;
      stamps.set(
        file,
        `${stat.ctimeNs}:${stat.mtimeNs}:${stat.size}:${stat.ino}`,
      );
      const data = indexedText(abs(file), stat);
      if (
        data &&
        (!snapshot || Buffer.from(data.toString()).equals(data))
      )
        return data;
    } catch {}
  }
  const dirs = new Map(),
    created = new Set(),
    modes = new Map();
  function stamp(file) {
    try {
      const s = fs.lstatSync(abs(file), { bigint: true });
      return `${s.ctimeNs}:${s.mtimeNs}:${s.size}:${s.ino}`;
    } catch {
      return undefined;
    }
  }
  function* scan(dir, fresh = false) {
    let entries;
    try {
      if (fs.realpathSync(abs(dir)) !== abs(dir)) return;
      entries = directory(abs(dir));
    } catch {
      return;
    }
    const known = dirs.get(dir)?.names;
    dirs.set(dir, {
      time: stamp(dir),
      names: new Set(entries.map((e) => e.name)),
    });
    for (const entry of entries) {
      yield;
      if (known?.has(entry.name)) continue;
      if (--remaining < 0 || budget <= 0) break;
      const file = path.join(dir, entry.name);
      if (entry.isDirectory() && !blocked(path.join(file, ".probe")))
        yield* scan(file, fresh);
      if (!entry.isFile()) continue;
      const data = read(file);
      if (data && data.length <= budget) {
        modes.set(file, fs.statSync(abs(file), { throwIfNoEntry: false })?.mode);
        budget -= data.length;
        files.set(file, fresh ? Buffer.alloc(0) : data);
        if (fresh) {
          created.add(file);
          stamps.delete(file);
          budget += data.length;
        }
      }
    }
  }
  let stopped = false;
  function* flush() {
    for (const [dir, info] of dirs) {
      yield;
      if (remaining <= 0) break;
      if (stamp(dir) !== info.time) {
        try {
          if (fs.realpathSync(abs(dir)) === abs(dir)) yield* scan(dir, true);
        } catch {}
      }
    }
    for (const [file, before] of files) {
      yield;
      const time = stamp(file);
      if (time === undefined) {
        if (!fs.existsSync(abs(file))) {
          files.delete(file);
          budget += before.length;
          report({
            before: before.toString(),
            after: null,
            mode: modes.get(file),
            title: "File removed",
            detail: file,
            lines: before
              .toString()
              .split("\n")
              .map((line) => "-" + line),
          });
        }
        continue;
      }
      if (!snapshot && time === stamps.get(file)) continue;
      const after = read(file);
      if (!after || (before.equals(after) && !(snapshot && created.has(file))))
        continue;
      budget += before.length - after.length;
      if (budget < 0) {
        files.delete(file);
        continue;
      }
      files.set(file, after);
      if (snapshot) {
        report({
          detail: file,
          before: created.has(file) ? null : before.toString(),
          after: after.toString(),
          mode: modes.get(file),
        });
        continue;
      }
      // Compare the exact bytes already checked above. Avoid launching a
      // synchronous external process for each modified file.
      const patch = createTwoFilesPatch(file, file, before.toString(), after.toString(),
        "", "", { context: 0, timeout: 40 });
      report({ title: "File changed", detail: file, lines: preview(patch) });
    }
  }
  function ready() {
    if (snapshot) return () => cooperative ? batched(flush()) : drain(flush());
    let pending, timer;
    function schedule() {
      if (stopped || timer || pending) return;
      timer = setTimeout(() => {
        timer = undefined;
        pending = flush();
        batched(pending)
          .catch(() => { /* A later poll retries inaccessible files. */ })
          .finally(() => { pending = undefined; });
      }, 40);
    }
    const poll = setInterval(schedule, Math.min(1800, 300 + files.size));
    return Object.assign(() => {
      if (stopped) return;
      stopped = true;
      clearInterval(poll);
      clearTimeout(timer);
      if (pending) drain(pending);
      drain(flush());
    }, { flush: schedule });
  }
  if (cooperative) return batched(scan(".")).then(ready);
  drain(scan("."));
  return ready();
}
