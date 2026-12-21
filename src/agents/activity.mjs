import {createTwoFilesPatch} from "diff";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFile, spawnSync } from "node:child_process";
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
  const secrets = [
    path.join(home, ".ssh"),
    path.join(home, ".aws"),
    path.join(home, ".gnupg"),
    path.join(home, ".tria-cli"),
  ].map((p) => `(subpath ${JSON.stringify(p)})`);
  const rootEsc = root.replace(/[.*+?^${}()|[\]\\"]/g, "\\$&");
  const projectSecrets = [
    `(regex #"^${rootEsc}/(.*/)?\\.env(\\.[^/]+)?$")`,
    `(regex #"^${rootEsc}/.*\\.(key|pem)$")`,
  ];
  const deny = [
    `(subpath ${JSON.stringify(root)})`,
    ...(isAncestor(realHome, realTmp)
      ? []
      : [...new Set([home, realHome])].map((p) => `(subpath ${JSON.stringify(p)})`)),
    ...secrets,
  ];
  const profile = `(version 1)(allow default)(deny file-write*)(allow file-write* ${allowWrite.join(" ")})(deny file-write* ${deny.join(" ")})(deny file-read* ${[...secrets, ...projectSecrets].join(" ")})`;
  return [
    "/usr/bin/sandbox-exec",
    [
      "-p",
      profile,
      bin,
      ...(bin === "agy" && args[0] !== "acp" ? ["--no-server"] : []),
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
export function watchChanges(report, { snapshot = false, cwd } = {}) {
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
      const stat = fs.lstatSync(abs(file));
      if (!stat.isFile() || stat.size > 128 * 1024) return;
      stamps.set(
        file,
        `${stat.ctimeMs}:${stat.mtimeMs}:${stat.size}:${stat.ino}`,
      );
      const data = fs.readFileSync(abs(file));
      if (
        !data.includes(0) &&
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
      const s = fs.lstatSync(abs(file));
      return `${s.ctimeMs}:${s.mtimeMs}:${s.size}:${s.ino}`;
    } catch {
      return undefined;
    }
  }
  function scan(dir, fresh = false) {
    let entries;
    try {
      entries = fs.readdirSync(abs(dir), { withFileTypes: true });
    } catch {
      return;
    }
    const known = dirs.get(dir)?.names;
    dirs.set(dir, {
      time: stamp(dir),
      names: new Set(entries.map((e) => e.name)),
    });
    for (const entry of entries) {
      if (known?.has(entry.name)) continue;
      if (--remaining < 0 || budget <= 0) break;
      const file = path.join(dir, entry.name);
      if (entry.isDirectory() && !blocked(path.join(file, ".probe")))
        scan(file, fresh);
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
  scan(".");
  let stopped = false;
  function flush(async = false) {
    let count = 0;
    for (const [dir, info] of dirs) {
      if (remaining <= 0) break;
      if (stamp(dir) !== info.time) {
        try {
          if (fs.realpathSync(abs(dir)) === abs(dir)) scan(dir, true);
        } catch {}
      }
    }
    for (const [file, before] of files) {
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
          if (!snapshot && async && ++count >= 6) break;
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
      if(process.platform==="win32"){
        const patch=createTwoFilesPatch(file,file,before.toString(),after.toString(),"","",{context:0,timeout:500});
        if(patch)report({title:"File changed",detail:file,lines:preview(patch)});
      } else if (async) {
        const child = execFile(
          "diff",
          ["-U0", "-", "./" + file],
          { cwd: realCwd, encoding: "utf8", timeout: 500 },
          (err, stdout) => {
            if (!stopped && err?.code === 1)
              report({
                title: "File changed",
                detail: file,
                lines: preview(stdout),
              });
          },
        );
        child.stdin?.on("error", () => {});
        child.stdin?.end(before);
      } else {
        const result = spawnSync("diff", ["-U0", "-", "./" + file], {
          cwd: realCwd,
          input: before,
          encoding: "utf8",
          timeout: 500,
        });
        if (result.status === 1)
          report({
            title: "File changed",
            detail: file,
            lines: preview(result.stdout),
          });
      }
      if (!snapshot && async && ++count >= 6) break;
    }
  }
  if (snapshot) return flush;
  const timer = setInterval(
    () => flush(true),
    Math.min(1800, 300 + files.size),
  );
  return Object.assign(
    () => {
      stopped = true;
      clearInterval(timer);
      flush(false);
    },
    { flush: () => flush(false) },
  );
}
