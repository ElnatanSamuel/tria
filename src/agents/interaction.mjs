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
export async function permission(ask, tool, details) {
  const raw = JSON.stringify(details, null, 2);
  const body = raw;
  return (
    (await ask({
      title: "Approve " + tool + " once?",
      details: body,
      items: ["Deny", "Allow once"],
    })) === 1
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

export function readCommand(command) {
  if (command === "pwd") return true;
  if (
    typeof command !== "string" ||
    /[\x00-\x1f\x7f]/.test(command) ||
    command.length > 12000
  )
    return false;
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
export async function claudeControl(req, ask, mode, manualCommands = false) {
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
    if (await permission(ask, "Bash (may change files)", input))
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
  if (await permission(ask, req.tool_name, input))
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
