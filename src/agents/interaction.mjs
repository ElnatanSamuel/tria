import { permissionKey } from "./permissions.mjs";

export const modes = {
  manual: "Manual · approve each proposed edit",
  plan: "Plan · no implementation",
  edits: "Accept edits · allow workspace changes",
  auto: "Auto · provider reviews requests",
  full: "Full access · bypass native approval checks",
};
export function supported(a) {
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
export async function permission(ask, tool, details, scopeOpts) {
  const key = permissionKey(tool, details);
  if (scopeOpts?.guard?.isAllowed(key, scopeOpts.taskRules)) return true;
  const raw = JSON.stringify(details, null, 2);
  const body = raw;
  const items = scopeOpts?.guard
    ? [
        "Deny",
        "Allow once",
        "Allow for this task",
        "Allow for this session",
        ...(key.startsWith("cmd:") ? ["Always allow this exact command"] : []),
      ]
    : ["Deny", "Allow once"];
  const choice = await ask({
    title: "Approve " + tool + " once?",
    details: body,
    items,
  });
  if (!choice || choice < 1) return false;
  const scope = [null, "once", "task", "session", "always"][choice];
  if (scope && scopeOpts?.guard)
    scopeOpts.guard.grant(key, scope, scopeOpts.taskRules);
  return true;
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
  "tree",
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
  "uniq",
  "cut",
  "tr",
  "nl",
  "diff",
  "cmp",
  "strings",
  "shasum",
  "md5",
  "fd",
  "ag",
  "sg",
  "bat",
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
    / +(?:'([^']*)'|"((?:[^"\\$`]|\\[^$`])*)"|([\w./:@,+*^?~=-]+))(?= |$)/y;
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

function splitUnquotedPipes(cmd) {
  const parts = [];
  let cur = "",
    quote = null,
    esc = false;
  for (let i = 0; i < cmd.length; i++) {
    const ch = cmd[i];
    if (esc) {
      cur += ch;
      esc = false;
      continue;
    }
    if (ch === "\\" && quote !== "'") {
      cur += ch;
      esc = true;
      continue;
    }
    if (quote) {
      if (ch === quote) quote = null;
      cur += ch;
      continue;
    }
    if (ch === "'" || ch === '"') {
      quote = ch;
      cur += ch;
      continue;
    }
    if (ch === "|") {
      if (cmd[i + 1] === "|") return null; // reject ||
      parts.push(cur.trim());
      cur = "";
      continue;
    }
    cur += ch;
  }
  if (quote) return null;
  parts.push(cur.trim());
  return parts.every(Boolean) ? parts : null;
}

function singleReadCommand(command) {
  if (command === "pwd" || command === "ls") return true;
  if (
    typeof command !== "string" ||
    /[\x00-\x1f\x7f]/.test(command) ||
    command.length > 12000
  )
    return false;
  const head = /^([\w./-]+)(?: +(.*))?$/.exec(command.trim());
  if (!head) return false;
  const base = head[1].split("/").pop();
  const rest = head[2] ? " " + head[2] : "";
  if (simpleReadBins.has(base)) return splitLiteralArgs(rest) !== null;
  if (base === "command") {
    const args = splitLiteralArgs(rest);
    return Boolean(args && args.length >= 2 && ["-v", "-V"].includes(args[0]));
  }
  if (base === "node") {
    const args = splitLiteralArgs(rest);
    return Boolean(
      args &&
        (args.every((a) => ["-v", "--version"].includes(a)) ||
          (args.length === 2 && args[0] === "--check")),
    );
  }
  if (base === "npm") {
    const args = splitLiteralArgs(rest);
    return Boolean(
      args &&
        args.length &&
        ["-v", "--version", "ls", "list", "view", "info"].includes(args[0]),
    );
  }
  if (base === "ctags") {
    const args = splitLiteralArgs(rest);
    return Boolean(args && args.includes("-x") && !args.includes("-o"));
  }
  if (base === "git") {
    const args = splitLiteralArgs(rest);
    return Boolean(args && args.length && gitReadSubs.has(args[0]));
  }
  if (base === "find") {
    const args = splitLiteralArgs(rest);
    return Boolean(args && !args.some((a) => findUnsafe.has(a)));
  }
  const binary = /^(rg|grep|\/usr\/bin\/grep|\/bin\/grep) +/.exec(command)?.[1];
  if (!binary) return false;
  const grep = binary !== "rg";
  // A quoted | is a regex alternative. An unquoted | begins a pipeline.
  const literal =
    / +(?:'([^']*)'|"((?:[^"\\$`]|\\[^$`])*)"|([\w./:@,+-]+))(?= |$)/y;
  let at = binary.length,
    options = true,
    needsValue = false,
    search = false;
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
      if (arg === "-e" || arg === "--regexp") search = true;
      continue;
    }
    if (grep) {
      if (
        !grepFlags.has(arg) &&
        !/^-[rRnhiIsFwxlcoHEGvqaL]+$/.test(arg) &&
        !/^-[ABCm]\d+$/.test(arg) &&
        !/^--(?:include|exclude|exclude-dir)=.+$/.test(arg)
      )
        return false;
      continue;
    }
    if (arg === "--files") search = true;
    if (
      !searchFlags.has(arg) &&
      !/^-[niIsSFwxlcoUHN]+$/.test(arg) &&
      !/^-[ABCm]\d+$/.test(arg)
    )
      return false;
  }
  return search && !needsValue;
}

export function readCommand(command) {
  if (
    typeof command !== "string" ||
    /[\x00-\x1f\x7f]/.test(command) ||
    command.length > 12000
  )
    return false;
  const segments = splitUnquotedPipes(command);
  if (!segments) return false;
  return segments.every(singleReadCommand);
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
