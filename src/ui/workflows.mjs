import { conditions, conditionFields } from "../core/conditions.mjs";
import { selectEffort } from "./effort.mjs";
import { effortLabel, savedEffort } from "../agents/effort.mjs";
import { commands, settingsCommands, skills, readDoc } from "../core/tools.mjs";
import { agents, installed, models } from "../agents/engines.mjs";
import { gatewayConfigured } from "../agents/profiles.mjs";

export function validName(name, known) {
  return (
    /^[a-z][a-z0-9-]{0,39}$/.test(name) &&
    !known.has(name) &&
    ![
      ...Object.keys(commands),
      ...Object.keys(settingsCommands),
      ...agents,
      "roles",
      "role",
      "settings",
      "team",
      "skill",
      "model",
      "md",
      "snapshot",
      "workflows",
      "approve",
      "reject",
      "plan",
      "skills",
      "settings",
      "constructor",
    ].includes(name)
  );
}
export function prepareFlow(name, flow, task, known = skills()) {
  if (!validName(name, known))
    throw Error("Command conflict. Rename this workflow in /workflows.");
  if (!flow.length) throw Error("Add a step in /workflows.");
  return flow.map((s, i) => {
    const file = s.skill && known.get(s.skill);
    if (s.skill && !file)
      throw Error(
        "Missing skill /" + s.skill + ". Edit /" + name + " in /workflows.",
      );
    const skill = file
      ? "Skill file " +
        file +
        "\n" +
        readDoc(file).replaceAll("$ARGUMENTS", () => task)
      : "";
    return {
      a: s.a,
      model: s.model,
      effort: s.effort,
      ...conditionFields(s),
      role: s.write ? "code" : "review",
      custom: {
        label:
          "/" +
          name +
          " · " +
          (i + 1) +
          "/" +
          flow.length +
          " · " +
          (s.skill ? "/" + s.skill : s.write ? "Edit" : "Read"),
        instruction: s.instruction,
        skill,
      },
    };
  });
}

const describe = (s) =>
  (s.skill ? "/" + s.skill : s.instruction.slice(0, 32)) +
  " · " +
  (s.write ? "edit" : "read") +
  " · " +
  s.a +
  " / " +
  (s.model || "default") +
  effortLabel(s.effort) +
  (s.after
    ? " · " + conditions[s.after] + (s.retries ? " ×" + s.retries : "")
    : "");
export async function workflowMenu({
  db,
  ask,
  agent,
  save,
  add,
  set,
  settings,
  parallel,
  specialists = {},
  work,
  start = false,
}) {
  const known = skills();
  const names = Object.keys(db.flows);
  const choose = (title, items) => ask({ title, items });
  const text = (title) => ask({ title, free: true });
  const available = installed.filter(
    (a) => a !== "free" || gatewayConfigured(),
  );
  if (!available.length) throw Error("Use /auth to install a provider first.");
  const route = routePicker(db, ask, work, available);
  const action = async () => {
    const list = [...known.keys()].sort();
    const choice = await choose("What should this step do?", [
      "Write instructions…",
      ...list.map((n) => "/" + n),
      ...Object.keys(specialists).map((n) => "Agent · /" + n),
    ]);
    if (choice > list.length)
      return { profile: Object.values(specialists)[choice - list.length - 1] };
    if (choice === 0)
      return {
        instruction: await text(
          "Step instructions · previous results are included automatically",
        ),
      };
    return {
      skill: list[choice - 1],
      instruction: "Apply the selected skill to the requested task.",
    };
  };
  const access = async () =>
    (await choose("Step permissions", [
      "Read only",
      "Edit · follow current mode",
    ])) === 1;
  const nameFor = async (old) => {
    for (;;) {
      const name = (await text("Slash command name · e.g. audit-fix"))
        .replace(/^\//, "")
        .toLowerCase();
      if (
        validName(name, known) &&
        ((!names.includes(name) && !Object.hasOwn(specialists, name)) ||
          name === old)
      )
        return name;
      await choose("Name taken or invalid. Use letters, numbers and hyphens.", [
        "Try again",
      ]);
    }
  };
  let original, name, steps;
  if (!start) {
    const pick = await choose("Workflows · all projects", [
      "Create workflow…",
      "Plan → Code → Review · default settings",
      "Run default workflow…",
      "Parallel · run different tasks…",
      ...names.map((n) => "/" + n + " · " + db.flows[n].length + " steps"),
    ]);
    if (pick === 1) return settings();
    if (pick === 2) return set("/workflow ");
    if (pick === 3) return parallel();
    if (pick >= 4) {
      name = original = names[pick - 4];
      steps = structuredClone(db.flows[name]);
      const next = await choose(
        "/" + name + " · " + steps.map((s) => s.skill || s.a).join(" → "),
        [
          "Run · add optional task",
          "Edit steps",
          "Rename",
          "Duplicate",
          "Delete",
        ],
      );
      if (next === 0) return set("/" + name + " ");
      if (next === 4) {
        if (
          (await choose("Delete /" + name + " from all projects?", [
            "Cancel",
            "Delete",
          ])) === 1
        ) {
          delete db.flows[name];
          save();
          add("Workflow deleted", "/" + name);
        }
        return;
      }
      if (next === 2 || next === 3) {
        if (next === 3) original = undefined;
        name = await nameFor(original);
      }
    }
  }
  if (!steps) {
    const pony = known.has("ponytail-audit");
    const template = await choose("Start with", [
      "Blank workflow",
      "Audit → Fix" + (pony ? " · /ponytail-audit" : ""),
      "Plan → Code → Review",
      "Audit → Fix → Verify · stop if clean, retry once",
    ]);
    name =
      template === 1 &&
      !names.includes("audit-fix") &&
      !Object.hasOwn(specialists, "audit-fix") &&
      validName("audit-fix", known)
        ? "audit-fix"
        : await nameFor();
    const make = (instruction, write, role) => ({
      instruction,
      write,
      ...(db.roles[role] || { a: agent, model: db.choices[agent] || "" }),
    });
    steps =
      template === 1 || template === 3
        ? [
            {
              ...make(
                "Audit the requested scope and report actionable findings with file paths and evidence.",
                false,
                "review",
              ),
              ...(pony ? { skill: "ponytail-audit" } : {}),
            },
            make(
              "Fix the verified findings from the audit. Test the changes and report anything unresolved.",
              true,
              "code",
            ),
          ]
        : template === 2
          ? [
              make(
                "Inspect the project and propose an implementation plan.",
                false,
                "plan",
              ),
              make(
                "Implement the preceding plan and test the changes.",
                true,
                "code",
              ),
              make(
                "Review the implementation against the request. Report any remaining issues.",
                false,
                "review",
              ),
            ]
          : [];
    if (template === 3) {
      steps[0].after = "stopPass";
      steps.push({
        ...make(
          "Verify the latest fixes against the audit. Run relevant tests when permitted. Report unresolved issues with evidence.",
          false,
          "review",
        ),
        after: "retry",
        retries: 1,
      });
    }
    for (const [i, step] of steps.entries())
      Object.assign(
        step,
        await route(
          i +
            1 +
            "/" +
            steps.length +
            " · " +
            (template === 1 || template === 3
              ? ["Audit", "Fix", "Verify"]
              : ["Plan", "Code", "Review"])[i],
        ),
      );
  }
  for (;;) {
    const index = await choose("/" + name + " · select a step to edit", [
      ...steps.map((s, i) => i + 1 + ". " + describe(s)),
      "+ Add step",
      ...(steps.length ? ["Save workflow"] : []),
      "Discard changes",
    ]);
    if (index === steps.length) {
      const step = await action();
      if (step.profile) steps.push({ ...step.profile });
      else
        steps.push({
          ...step,
          write: await access(),
          ...(await route("Step " + (steps.length + 1))),
        });
    } else if (index === steps.length + 1 && steps.length) {
      if (steps[0]?.after === "retry") {
        await choose(
          "A retry needs a preceding step. Move the check or change its condition.",
          ["Back"],
        );
        continue;
      }
      if (original && original !== name) delete db.flows[original];
      db.flows[name] = steps;
      save();
      add(
        "Saved for all projects · /" + name,
        steps.map((s, i) => i + 1 + ". " + describe(s)).join("\n") +
          "\n\nRun /" +
          name +
          " with an optional task.",
      );
      return;
    } else if (index > steps.length) return;
    else {
      const step = steps[index];
      const edit = await choose(describe(step), [
        "Change agent, model and effort",
        "Edit instructions",
        "Change action or skill",
        "Change permissions",
        "Move earlier",
        "Move later",
        "Remove step",
        "After step · " + conditions[step.after || "always"],
        "Back",
      ]);
      if (edit === 0) Object.assign(step, await route());
      if (edit === 1)
        step.instruction = await text(
          "Replace instructions · " + step.instruction,
        );
      if (edit === 2) {
        delete step.skill;
        const selected = await action();
        Object.assign(step, selected.profile || selected);
      }
      if (edit === 3) step.write = await access();
      if (edit === 4 && index > 0)
        steps.splice(index - 1, 0, ...steps.splice(index, 1));
      if (edit === 5 && index < steps.length - 1)
        steps.splice(index + 1, 0, ...steps.splice(index, 1));
      if (edit === 6) steps.splice(index, 1);
      if (edit === 7) {
        const keys = Object.keys(conditions).filter(
          (k) => index > 0 || k !== "retry",
        );
        const after =
          keys[
            await choose(
              "After step " + (index + 1) + " · use the agent’s verdict",
              keys.map((k) => conditions[k]),
            )
          ];
        const retries =
          after === "retry"
            ? 1 + (await choose("Maximum extra attempts", ["1", "2", "3"]))
            : undefined;
        delete step.after;
        delete step.retries;
        Object.assign(step, conditionFields({ after, retries }));
      }
    }
  }
}

export function routePicker(db, ask, work, available) {
  const choose = (title, items) => ask({ title, items });
  const text = (title) => ask({ title, free: true });
  const cache = new Map();
  const route = async (label = "Step") => {
    const a =
      available[
        await choose(
          label + " · Choose harness",
          available.map((a) => (a === "free" ? "Custom Gateway" : a)),
        )
      ];
    work("Loading models for " + a);
    let ids = [];
    try {
      ids = cache.get(a) ?? (await models(a));
      cache.set(a, ids);
    } catch {
    } finally {
      work("");
    }
    const options = [
      ...new Set(
        [
          "default",
          db.choices[a],
          ...(db.recent[a] || []),
          ...Object.values(db.flows)
            .flat()
            .filter((s) => s.a === a)
            .map((s) => s.model),
          ...ids,
        ].filter(Boolean),
      ),
    ];
    const index = await choose(label + " · " + a + " · Choose model", [
      ...options,
      "Enter model ID…",
    ]);
    const model =
      index === 0 ? "" : (options[index] ?? (await text("Model ID")));
    const effort = await selectEffort(a, model, ask, savedEffort(db, a, model));
    return { a, model, effort };
  };
  return route;
}
