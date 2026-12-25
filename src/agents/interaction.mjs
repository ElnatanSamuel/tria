import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { policy } from "../core/project.mjs";
import { permissionKey } from "./permissions.mjs";

export const modes = {
  manual: "Manual · approve each proposed edit",
  plan: "Plan · no implementation",
  edits: "Accept edits · allow workspace changes",
  auto: "Auto · provider reviews requests",
  full: "Full access · bypass native approval checks",
};
export function supported(a) {
  if (a === "api") return ["plan", "manual"];
  if (a === "gemini") return ["manual", "plan", "edits", "full"];
  return Object.keys(modes);
}
export function effective(a, role, mode) {
  if (["plan", "review", "improve"].includes(role)) return "plan";
  if (!supported(a).includes(mode))
    throw Error(a + " cannot use " + mode + ". Choose another /mode.");
  return mode;
}
export function cliFlags(a, mode, id) {
  const resume = id ? [a === "agy" ? "--conversation" : "--resume", id] : [];
  if (a === "agy") {
    if (mode === "full") return [...resume, "--dangerously-skip-permissions"];
    const flag = { plan: "plan", edits: "accept-edits", auto: "auto" }[mode];
    return flag ? [...resume, "--mode", flag] : resume;
  }
  if (a === "gemini")
    return [
      ...resume,
      "--approval-mode",
      { manual: "default", plan: "plan", edits: "auto_edit", full: "yolo" }[
        mode
      ],
    ];
  return [
    ...resume,
    "--permission-mode",
    {
      manual: "default",
      plan: "plan",
      edits: "acceptEdits",
      auto: "auto",
      full: "bypassPermissions",
    }[mode],
  ];
}
export function codexPolicy(mode) {
  return {
    sandbox: {
      plan: "read-only",
      manual: "read-only",
      edits: "workspace-write",
      auto: "workspace-write",
      full: "danger-full-access",
    }[mode],
    approvalPolicy: ["plan", "full"].includes(mode) ? "never" : "on-request",
    approvalsReviewer: mode === "auto" ? "auto_review" : "user",
  };
}
export async function questions(items, ask) {
  if (!Array.isArray(items) || !items.length)
    throw Error("Empty question batch.");
  const answers = [];
  for (const [index, item] of items.entries()) {
    if (item.isSecret) throw Error("Secret input requires the native CLI.");
    const title = index + 1 + " / " + items.length + "   " + item.question;
    const choices = item.options || [];
    const selected = new Set();
    for (;;) {
      if (!choices.length) {
        answers.push([await ask({ title, free: true })]);
        break;
      }
      const multi = !!item.multiSelect;
      const rows = choices.map(
        (o, i) =>
          (multi ? (selected.has(i) ? "☑ " : "☐ ") : "") +
          o.label +
          (o.description ? " — " + o.description : ""),
      );
      const other = item.isOther !== false;
      if (other) rows.push("Write my own answer…");
      if (multi && selected.size) rows.push("Done");
      const i = await ask({ title, items: rows });
      if (i < choices.length) {
        if (!multi) {
          answers.push([choices[i].label]);
          break;
        }
        if (selected.has(i)) selected.delete(i);
        else selected.add(i);
        continue;
      }
      const values = Array.from(selected, (j) => choices[j].label);
      if (other && i === choices.length)
        values.push(await ask({ title, free: true }));
      answers.push(values);
      break;
    }
  }
  return answers;
}
// A session grant follows the program, or the verb for multi-command CLIs.
// Shell expressions and interpreter payloads have no reusable prefix.
const verbTools = new Set([
  "git",
  "npm",
  "pnpm",
  "yarn",
  "bun",
  "cargo",
  "go",
  "docker",
  "kubectl",
  "gh",
  "aws",
  "gcloud",
  "pip",
  "pip3",
  "brew",
  "make",
  "uv",
  "deno",
]);
const scripts =
  /^(?:node|python[\d.]*|ruby|perl|php|bash|sh|zsh|fish|dash|pwsh|npx|tsx|ts-node)$/;
const exactTools = new Set([
  "eval",
  "exec",
  "env",
  "command",
  "sudo",
  "doas",
  "xargs",
  "source",
  ".",
  "time",
  "nohup",
  "powershell",
  "cmd",
  "rm",
  "mv",
  "cp",
  "chmod",
  "chown",
  "dd",
  "curl",
  "wget",
  "tee",
  "ln",
  "truncate",
  "sed",
  "awk",
  "gawk",
  "tar",
  "zip",
  "unzip",
  "rsync",
  "ssh",
  "scp",
  "sftp",
  "open",
  "osascript",
  "sqlite3",
  "psql",
  "mysql",
  "openssl",
]);

function sessionPrefix(command) {
  if (!command || command.length > 12000 || /[\x00-\x1f\x7f]/.test(command))
    return;
  const match = /^([\w./+-]+)( .*)?$/.exec(command);
  if (!match) return;
  const [, program, tail = ""] = match;
  const tool = program.split("/").pop();
  if (!tool || exactTools.has(tool)) return;
  const args = splitLiteralArgs(tail);
  if (!args) return;
  if (
    (tool === "find" ||
      tool === "sort" ||
      tool === "ctags" ||
      simpleReadBins.has(tool) ||
      (tool === "git" && gitReadSubs.has(args[0]))) &&
    !readCommand(command)
  )
    return;
  const prefix = [program];
  if (verbTools.has(tool) || scripts.test(tool)) {
    const count = ["run", "run-script", "exec", "compose", "-m"].includes(
      args[0],
    )
      ? 2
      : 1;
    for (let i = 0; i < count; i++) {
      const word = args[i];
      if (
        !(i === 0 && word === "-m" && tool.startsWith("python")) &&
        !/^[\w./][\w./:+-]*$/.test(word || "")
      )
        return;
      prefix.push(word);
    }
  }
  return prefix.join(" ");
}

export function scopedApproval(key, scopeOpts) {
  const { guard, taskRules } = scopeOpts || {};
  const command = key.startsWith("cmd:") ? key.slice(4) : "";
  const search = /^(?:(?:\/usr)?\/bin\/)?(grep|rg) /.exec(command)?.[1];
  const group = search && readCommand(command) ? "search:" + search : null;
  const prefix = search ? undefined : sessionPrefix(command);
  const sessionKey = group || (prefix ? "program:" + prefix : key);
  const suffix = group
    ? " · " + search + " searches"
    : command
      ? " · exact command"
      : "";
  const items = ["Deny", "Allow once"];
  if (guard && !key.startsWith("tool:")) {
    items.push(
      "Allow for this task" + suffix,
      "Allow for this session" +
        (prefix && !group ? " · " + prefix + " (any arguments)" : suffix),
    );
    if (command) items.push("Always allow this exact command");
  }
  return {
    items,
    allowed:
      guard?.isAllowed(key, taskRules) ||
      (sessionKey !== key && guard?.isAllowed(sessionKey, taskRules)),
    accept(choice) {
      if (!Number.isInteger(choice) || choice < 1 || choice >= items.length)
        return false;
      const scope = ["deny", "once", "task", "session", "always"][choice];
      const rule =
        scope === "session"
          ? sessionKey
          : scope === "task"
            ? group || key
            : key;
      guard?.grant(rule, scope, taskRules);
      return true;
    },
  };
}

export async function permission(ask, tool, details, scopeOpts) {
  const approval = scopedApproval(permissionKey(tool, details), scopeOpts);
  if (approval.allowed) return true;
  return approval.accept(
    await ask({
      title: "Approve " + tool + " once?",
      details: JSON.stringify(details, null, 2),
      items: approval.items,
    }),
  );
}
// ACP and Claude can represent a text search as shell execution. Recognize
// literal arguments only. The provider still needs a one-time approval.
const searchFlags = new Set([
  "--files",
  "--hidden",
  "--line-number",
  "--column",
  "--fixed-strings",
  "--ignore-case",
  "--smart-case",
  "--case-sensitive",
  "--word-regexp",
  "--files-with-matches",
  "--count",
  "--no-heading",
  "--heading",
  "--multiline",
  "--no-config",
  "--no-filename",
  "--with-filename",
  "--only-matching",
]);
const searchValues = new Set([
  "-g",
  "--glob",
  "-t",
  "--type",
  "-e",
  "--regexp",
  "-A",
  "-B",
  "-C",
  "--context",
  "--before-context",
  "--after-context",
  "-m",
  "--max-count",
]);

const grepFlags = new Set([
  "--recursive",
  "--line-number",
  "--ignore-case",
  "--fixed-strings",
  "--extended-regexp",
  "--invert-match",
  "--word-regexp",
  "--count",
  "--files-with-matches",
  "--with-filename",
  "--only-matching",
]);

const simpleReadBins = new Set([
  "ls",
  "cat",
  "head",
  "tail",
  "wc",
  "stat",
  "file",
  "pwd",
  "du",
  "df",
  "which",
  "whereis",
  "uname",
  "basename",
  "dirname",
  "realpath",
  "readlink",
  "sort",
  "cut",
  "tr",
  "nl",
  "diff",
  "cmp",
  "strings",
  "shasum",
  "md5",
  "ps",
  "echo",
]);
const gitReadSubs = new Set([
  "status",
  "diff",
  "log",
  "show",
  "branch",
  "rev-parse",
  "ls-files",
  "ls-tree",
  "describe",
  "tag",
  "blame",
  "shortlog",
  "grep",
]);
const findUnsafe = new Set([
  "-exec",
  "-execdir",
  "-ok",
  "-okdir",
  "-delete",
  "-fprint",
  "-fprint0",
  "-fprintf",
  "-fls",
]);

function splitLiteralArgs(rest) {
  const literal =
    / +(?:'([^']*)'|"((?:[^"\\$`]|\\[^$`])*)"|([\w./:@,+^~=-]+))(?= |$)/y;
  const args = [];
  let at = 0;
  while (at < rest.length) {
    literal.lastIndex = at;
    const match = literal.exec(rest);
    if (!match) return null;
    at = literal.lastIndex;
    args.push(match[1] ?? match[2] ?? match[3]);
  }
  return args;
}

function isBlockedArgTarget(target, blocked) {
  if (blocked(target)) return true;
  try {
    return fs.existsSync(target) && blocked(fs.realpathSync(target));
  } catch {
    return false;
  }
}

function hasBlockedArg(args, { skipFirst = false, gitRef = false } = {}) {
  const { blocked } = policy();
  let opts = true;
  let seen = 0;
  for (const a of args) {
    if (opts && a === "--") {
      opts = false;
      continue;
    }
    if (opts && a.startsWith("-")) {
      const eq = a.indexOf("=");
      if (eq !== -1) {
        const val = a.slice(eq + 1);
        const expanded = val.startsWith("~/")
          ? `${os.homedir()}/${val.slice(2)}`
          : val;
        if (expanded && isBlockedArgTarget(expanded, blocked)) return true;
      }
      continue;
    }
    if (skipFirst && seen++ === 0) continue;
    const target = a.startsWith("~/")
      ? `${os.homedir()}/${a.slice(2)}`
      : a;
    if (isBlockedArgTarget(target, blocked)) return true;
    if (gitRef && target.includes(":")) {
      const refPath = target.slice(target.lastIndexOf(":") + 1);
      if (refPath && isBlockedArgTarget(refPath, blocked)) return true;
    }
  }
  return false;
}

export function readCommand(command) {
  if (command === "pwd" || command === "ls") return true;
  if (
    typeof command !== "string" ||
    /[\x00-\x1f\x7f]/.test(command) ||
    command.length > 12000
  )
    return false;
  const head = /^([\w./-]+)(?: +(.*))?$/.exec(command.trim());
  if (!head) return false;
  if (head[1].includes("/") && !/^\/(?:usr\/)?bin\/[\w-]+$/.test(head[1])) return false;
  const base = head[1].split("/").pop();
  const rest = head[2] ? " " + head[2] : "";
  if (base === "tree") {
    const args = splitLiteralArgs(rest);
    return Boolean(args && !args.some(a => /^-[^-]*o/.test(a) || a.startsWith("--output")) && !hasBlockedArg(args));
  }
  if (base === "sort") {
    const args = splitLiteralArgs(rest);
    if (!args) return false;
    let opts = true;
    for (const a of args) {
      if (opts && a === "--") {
        opts = false;
        continue;
      }
      if (
        opts &&
        (/^-[^-]*o/.test(a) ||
          a === "--output" ||
          a.startsWith("--output=") ||
          a === "--compress-program" ||
          a.startsWith("--compress-program=") ||
          a === "--files0-from" ||
          a.startsWith("--files0-from="))
      )
        return false;
    }
    if (hasBlockedArg(args)) return false;
    return true;
  }
  if (simpleReadBins.has(base)) {
    const args = splitLiteralArgs(rest);
    return args !== null && !hasBlockedArg(args);
  }
  if (base === "command") {
    const args = splitLiteralArgs(rest);
    return Boolean(args && args.length >= 2 && ["-v", "-V"].includes(args[0]));
  }
  if (base === "node") {
    const args = splitLiteralArgs(rest);
    return Boolean(
      args &&
      (args.every((a) => ["-v", "--version"].includes(a)) ||
        (args.length === 2 && args[0] === "--check" && !hasBlockedArg(args))),
    );
  }
  if (base === "npm") {
    const args = splitLiteralArgs(rest);
    return Boolean(
      args &&
      args.length &&
      ["-v", "--version", "ls", "list"].includes(args[0]) &&
      !hasBlockedArg(args),
    );
  }
  if (base === "ctags") {
    const args = splitLiteralArgs(rest);
    return Boolean(
      args &&
      args.includes("-x") &&
      !args.some(
        (a) =>
          a === "-o" ||
          a.startsWith("-o") ||
          a === "-f" ||
          a.startsWith("-f") ||
          a === "--options" ||
          a.startsWith("--options="),
      ) &&
      !hasBlockedArg(args),
    );
  }
  if (base === "git") {
    const args = splitLiteralArgs(rest);
    if (!args || !args.length || !gitReadSubs.has(args[0])) return false;
    for (const a of args.slice(1)) {
      if (
        a === "--output" ||
        a.startsWith("--output=") ||
        a === "--ext-diff" ||
        a === "--open-files-in-pager" ||
        a.startsWith("--open-files-in-pager=") ||
        (args[0] === "grep" &&
          (a === "-O" || a.startsWith("-O") || /^-[^-]*f/.test(a)))
      )
        return false;
    }
    // A positional argument can create a ref even without any write flags.
    if (args[0] === "branch" || args[0] === "tag") {
      const listing = args[0] === "branch"
        ? /^(?:--(?:list|show-current|all|remotes|verbose|no-color)|-[arv]+)$/
        : /^(?:--list|-l|--no-color)$/;
      return args.slice(1).every(arg => listing.test(arg));
    }
    if (args[0] !== "branch" && args[0] !== "tag") {
      const dd = args.indexOf("--");
      const pathArgs = dd >= 0 ? args.slice(dd + 1) : args.slice(1);
      if (hasBlockedArg(pathArgs, { gitRef: true })) return false;
    }
    return true;
  }
  if (base === "find") {
    const args = splitLiteralArgs(rest);
    return Boolean(
      args && !args.some((a) => findUnsafe.has(a)) && !hasBlockedArg(args),
    );
  }
  const binary = /^((?:(?:\/usr)?\/bin\/)?(?:rg|grep)) +/.exec(command)?.[1];
  if (!binary) return false;
  const grep = binary.endsWith("grep");
  // A quoted | is a regex alternative. An unquoted | begins a pipeline.
  const literal =
    / +(?:'([^']*)'|"((?:[^"\\$`]|\\[^$`])*)"|([\w./:@,+-]+))(?= |$)/y;
  let at = binary.length,
    options = true,
    needsValue = false,
    search = false,
    recursiveGrep = false,
    rgHidden = false,
    rgFiles = false;
  const pathArgs = [];
  let explicitPattern = false;
  while (at < command.length) {
    literal.lastIndex = at;
    const match = literal.exec(command);
    if (!match) return false;
    at = literal.lastIndex;
    const arg = match[1] ?? match[2] ?? match[3];
    if (needsValue) {
      needsValue = false;
      continue;
    }
    if (!options || !arg.startsWith("-")) {
      search = true;
      pathArgs.push(arg);
      continue;
    }
    if (arg === "--") {
      options = false;
      continue;
    }
    if (
      searchValues.has(arg) &&
      !(grep && ["-g", "--glob", "-t", "--type"].includes(arg))
    ) {
      needsValue = true;
      if (arg === "-e" || arg === "--regexp") {
        search = true;
        explicitPattern = true;
      }
      continue;
    }
    if (grep) {
      if (arg === "--recursive" || /^-[^-]*[rR]/.test(arg)) recursiveGrep = true;
      if (
        !grepFlags.has(arg) &&
        !/^-[rRnhiIsFwxlcoHEGvqaL]+$/.test(arg) &&
        !/^-[ABCm]\d+$/.test(arg) &&
        !/^--(?:include|exclude|exclude-dir)=.+$/.test(arg)
      )
        return false;
      continue;
    }
    if (arg === "--files") {
      search = true;
      explicitPattern = true;
      rgFiles = true;
    }
    if (arg === "--hidden") rgHidden = true;
    if (
      !searchFlags.has(arg) &&
      !/^-[niIsSFwxlcoUHN]+$/.test(arg) &&
      !/^-[ABCm]\d+$/.test(arg)
    )
      return false;
  }
  if (!grep && rgHidden && !rgFiles) return false;
  if (grep && recursiveGrep) {
    const targets = pathArgs.slice(explicitPattern ? 0 : 1);
    const cwd = fs.realpathSync(process.cwd());
    const broad =
      !targets.length ||
      targets.some((t) => {
        try {
          const target = t.startsWith("~/")
            ? `${os.homedir()}/${t.slice(2)}`
            : t;
          const resolved = path.resolve(target);
          const rel = path.relative(cwd, resolved);
          return !rel || rel.startsWith("..") || path.isAbsolute(rel);
        } catch {
          return true;
        }
      });
    if (broad) return false;
  }
  return (
    search &&
    !needsValue &&
    !hasBlockedArg(pathArgs, { skipFirst: !explicitPattern })
  );
}
const pathKeys = [
  "file_path",
  "TargetFile",
  "AbsolutePath",
  "Path",
  "path",
  "renameTo",
  "file",
  "dir",
  "directory",
  "SearchPath",
  "DirectoryPath",
  "cwd",
];

function isStagedMedia(target) {
  try {
    const dir = path.join(fs.realpathSync("."), ".tria", "tmp");
    const real = fs.realpathSync(target);
    const rel = path.relative(dir, real);
    return (
      !rel.startsWith("..") &&
      !path.isAbsolute(rel) &&
      /^tria-paste-[0-9a-f-]+\.[a-z0-9]+$/i.test(rel)
    );
  } catch {
    return false;
  }
}

export function hasBlockedPath(...sources) {
  const { blocked } = policy();
  const seen = [];
  for (const src of sources) {
    if (!src) continue;
    if (Array.isArray(src)) {
      for (const item of src)
        seen.push(typeof item === "string" ? item : item?.path || "");
    } else if (typeof src === "object") {
      for (const key of pathKeys) if (src[key]) seen.push(src[key]);
    }
  }
  return seen.some((p) => {
    if (typeof p !== "string") return false;
    const trimmed = p.trim();
    if (!trimmed) return false;
    const target = trimmed.startsWith("~/")
      ? `${os.homedir()}/${trimmed.slice(2)}`
      : trimmed;
    if (isStagedMedia(target)) return false;
    if (blocked(target)) return true;
    try {
      return fs.existsSync(target) && blocked(fs.realpathSync(target));
    } catch {
      return false;
    }
  });
}

export async function claudeControl(
  req,
  ask,
  mode,
  manualCommands = false,
  scopeOpts,
) {
  if (req.subtype !== "can_use_tool")
    throw Error("Unsupported Claude control request.");
  const input = req.input || {};
  if (req.tool_name === "AskUserQuestion") {
    const answers = await questions(input.questions, ask);
    return {
      behavior: "allow",
      updatedInput: {
        ...input,
        answers: Object.fromEntries(
          input.questions.map((q, i) => [q.question, answers[i].join(", ")]),
        ),
      },
    };
  }
  if (
    manualCommands &&
    req.tool_name === "Bash" &&
    typeof input.command === "string" &&
    input.command.trim()
  ) {
    if (await permission(ask, "Bash (may change files)", input, scopeOpts))
      return { behavior: "allow", updatedInput: input };
    return { behavior: "deny", message: "Permission denied for Bash." };
  }
  const readOnly =
    ["Read", "Glob", "Grep", "LS"].includes(req.tool_name) ||
    (req.tool_name === "Bash" && readCommand(input.command));
  if (mode === "plan" && !readOnly)
    return {
      behavior: "deny",
      message:
        "Blocked in plan mode (read-only): " +
        req.tool_name +
        ". Use Read, Glob or Grep for inspection.",
    };
  if (
    mode === "plan" &&
    ["Read", "Glob", "Grep", "LS"].includes(req.tool_name) &&
    hasBlockedPath(input)
  )
    return {
      behavior: "deny",
      message:
        "Blocked excluded path in plan mode: " + req.tool_name + ".",
    };
  if (await permission(ask, req.tool_name, input, scopeOpts))
    return { behavior: "allow", updatedInput: input };
  return {
    behavior: "deny",
    message: "Permission denied for " + req.tool_name + ".",
  };
}

// Only accept simple, non-secret form fields. URL and credential flows stay native.
export async function mcpForm(p, ask) {
  const decline = { action: "decline", content: null, _meta: null };
  if (p.mode !== "form" || !p.requestedSchema?.properties) return decline;
  const fields = Object.entries(p.requestedSchema.properties);
  if (
    fields.some(
      ([key, v]) =>
        /secret|password|token|api.?key|credential/i.test(
          key + " " + v.title + " " + v.description,
        ) || !["boolean", "string", "number", "integer"].includes(v.type),
    )
  )
    return decline;
  if (
    (await ask({
      title: p.serverName + " · " + p.message,
      items: ["Decline", "Fill out form"],
    })) !== 1
  )
    return decline;
  const content = Object.create(null);
  for (const [name, v] of fields) {
    const title =
      (v.title || name) + (v.description ? " · " + v.description : "");
    if (
      !p.requestedSchema.required?.includes(name) &&
      (await ask({ title, items: ["Skip", "Answer"] })) === 0
    )
      continue;
    if (v.type === "boolean")
      content[name] = (await ask({ title, items: ["No", "Yes"] })) === 1;
    else if (v.enum?.length)
      content[name] = v.enum[await ask({ title, items: v.enum })];
    else if (v.oneOf?.length)
      content[name] =
        v.oneOf[
          await ask({ title, items: v.oneOf.map((x) => x.title || x.const) })
        ].const;
    else {
      const text = await ask({ title, free: true });
      if (v.type === "string") content[name] = text;
      else {
        if (!String(text ?? "").trim()) return decline;
        const n = Number(text);
        if (
          !Number.isFinite(n) ||
          (v.type === "integer" && !Number.isInteger(n)) ||
          n < v.minimum ||
          n > v.maximum
        )
          return decline;
        content[name] = n;
      }
    }
  }
  if (
    !(await permission(
      ask,
      "sending these answers to " + p.serverName,
      content,
    ))
  )
    return decline;
  return { action: "accept", content, _meta: null };
}
