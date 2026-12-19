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
  const body =
    raw.length > 12000 ? raw.slice(0, 12000) + "\n… (truncated)" : raw;
  return (
    (await ask({
      title: "Approve " + tool + " once?",
      details: body,
      items: ["Deny", "Allow once"],
    })) === 1
  );
}
export async function claudeControl(req, ask, mode) {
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
  if (mode === "plan")
    return {
      behavior: "deny",
      message:
        "Blocked in plan mode (read-only): " +
        req.tool_name +
        ". Switch mode with Shift+Tab or use a code step.",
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
