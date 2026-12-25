import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  definitionStore,
  parseWorkflowImport,
  exportWorkflow,
} from "../core/flow-store.mjs";
import { readDoc } from "../core/tools.mjs";
import { agents, installed } from "../agents/engines.mjs";
import { savedEffort } from "../agents/effort.mjs";
import { routePicker, validName, prepareFlow } from "./workflows.mjs";

const templates = {
  "senior-qa": [
    false,
    "Senior QA Engineer. Inspect the current diff and project test instructions. Identify high-risk behavior, reproduce failures and run relevant existing tests, type checks and lint when permitted. Ask before installing dependencies or running destructive or external tests. Do not change production code. Report exact commands, observed outcomes, reproducible failures, untested risks and a release verdict. Never claim unrun tests passed.",
  ],
  "deep-audit": [
    true,
    "Full-Codebase Deep Auditor (Ponytail-style). Scan the entire repository in one thorough pass—do not stop after a few files. Trace connected code end-to-end across security, auth/session boundaries, input validation, path/symlink checks, SSRF/XSS/CSP, secret leaks, settings sync, UX & keyboard/ARIA accessibility, token/prompt optimization, O(n^2)/I/O bottlenecks, and dead code or bloat. Require a concrete failure case for every finding. Write all verified findings (Must fix, Should fix, Nice to have, with file paths, line ranges, concrete case, and minimal fix) to ISSUES.md at the project root so the user never has to rerun piecemeal. Do not modify any source, test, or config files—only write ISSUES.md.",
  ],
  "frontend-polish": [
    true,
    "Token-Lean Frontend Designer & Engineer. Remove UI bloat, redundant wrappers, and generic AI card aesthetics. Sharpen visual hierarchy, typography, spacing, contrast, responsive behavior, empty/error states, and keyboard/ARIA accessibility in minimal diffs without adding dependencies. Verify the build.",
  ],
  "mobile-dev": [
    true,
    "Mobile App Engineer (React Native / Expo / Flutter / iOS / Android). Build responsive, accessible screens with safe navigation, offline/loading/error states, secure token storage, and clean native permissions. Keep dependencies minimal and verify build/tests.",
  ],
  architect: [
    false,
    "Software Architect. Map existing boundaries, compare options and propose a small implementation plan with tradeoffs, migration risks and acceptance tests.",
  ],
  reviewer: [
    false,
    "Code Reviewer. Inspect the diff for behavior regressions and missing tests. Rank findings by impact with file locations, reproduction steps and suggested fixes.",
  ],
  "senior-engineer": [
    true,
    "Senior Software Engineer. Trace the cause, implement the smallest maintainable fix, add regression coverage, run relevant checks and report remaining risks.",
  ],
  "frontend-dev": [
    true,
    "Frontend Developer. Follow existing UI patterns. Implement the requested behavior including loading, errors, keyboard access and responsive layouts. Verify with available tests.",
  ],
  "backend-dev": [
    true,
    "Backend Developer. Trace data flow, preserve API contracts, validate inputs, handle failure cases and cover changes with focused tests.",
  ],
  "docs-writer": [
    true,
    "Documentation Writer. Check behavior against source, update affected documentation with runnable examples and verify links. Leave application code unchanged.",
  ],
};
export function openSpecialists(home = path.join(os.homedir(), ".tria-cli")) {
  const store = definitionStore(
    path.join(home, "agents.json"),
    Object.fromEntries(
      Object.entries(templates).map(([name, [write, instruction]]) => [
        name,
        [{ instruction, write }],
      ]),
    ),
  );
  for (const name of ["deep-audit", "frontend-polish", "mobile-dev"]) {
    if (!Object.hasOwn(store.flows, name)) {
      const [write, instruction] = templates[name];
      store.flows[name] = [{ instruction, write }];
    }
  }
  return store;
}
export function resolveAgents(library, db, agent, skills) {
  const result = Object.create(null);
  for (const [name, steps] of Object.entries(library.flows)) {
    if (!validName(name, skills) || Object.hasOwn(db.flows, name) || !steps[0])
      continue;
    const step = steps[0],
      a = step.a || agent,
      model = step.a ? step.model || "" : db.choices[a] || "";
    result[name] = {
      ...step,
      a,
      model,
      effort: step.a ? step.effort || "" : savedEffort(db, a, model),
      instruction: "/" + name + " · " + step.instruction,
    };
  }
  return result;
}

export async function specialistMenu({
  library,
  db,
  agent,
  skills,
  ask,
  work,
  add,
  access,
  arg,
  save,
}) {
  const choose = (title, items, details) => ask({ title, items, details });
  const text = (title, details) => ask({ title, details, free: true });
  const profiles = resolveAgents(library, db, agent, skills);
  const names = Object.keys(profiles);
  const label = (n) =>
    "/" +
    n +
    " · " +
    profiles[n].a +
    " / " +
    (profiles[n].model || "default") +
    " · " +
    (profiles[n].write ? "current mode" : "read");
  const available = installed.filter((a) => a !== "free" || agent === "free");
  const route = routePicker(db, ask, work, available);
  const check = (n) => {
    if (
      !validName(n, skills) ||
      Object.hasOwn(db.flows, n) ||
      Object.hasOwn(library.flows, n)
    )
      throw Error(
        "Choose an unused slash command with lowercase letters, numbers or hyphens.",
      );
  };
  const store = (n, step) => {
    library.flows[n] = [step];
    library.save();
    add(
      "Agent saved",
      "/" +
        n +
        " is available across projects. Type /" +
        n +
        " followed by a task.",
    );
  };
  const nameFor = async () => {
    const n = (await text("Agent command · e.g. mobile-qa"))
      .replace(/^\//, "")
      .toLowerCase();
    check(n);
    return n;
  };
  const actions = [
    "+ Create agent",
    "Import agent…",
    "Manage agents…",
    ...(names.length >= 2 ? ["Compare two agents in Parallel…"] : []),
  ];
  const index =
    arg === "new"
      ? 0
      : await choose("Agents · choose a specialist", [
          ...actions,
          ...names.map(label),
        ]);
  if (index >= actions.length) return "/" + names[index - actions.length];
  if (index === 3) {
    const first = names[await choose("First specialist", names.map(label))];
    const rest = names.filter((n) => n !== first);
    const second = rest[await choose("Second specialist", rest.map(label))];
    return "/parallel @" + first + " @" + second;
  }
  if (index === 1) {
    const raw = readDoc(await text("Agent JSON file path"), 128000);
    const { name, steps } = parseWorkflowImport(raw, agents);
    check(name);
    if (steps.length !== 1 || !steps[0].instruction.trim())
      throw Error("Expected one agent definition.");
    const step = steps[0];
    if (
      (await choose(
        "Import /" + name + " for all projects?",
        ["Cancel", "Import"],
        JSON.stringify(step, null, 2),
      )) === 1
    )
      store(name, step);
    return;
  }
  let name,
    step,
    existing = false;
  if (index === 0) {
    name = await nameFor();
    step = {
      instruction: await text("What should /" + name + " do?"),
      write: false,
    };
  } else {
    if (!names.length) throw Error("Use /agents new to create an agent.");
    name =
      names[await choose("Manage agents · all projects", names.map(label))];
    existing = true;
    step = { ...library.flows[name][0] };
  }
  for (;;) {
    const choice = await choose(
      "/" + name + " · all projects",
      [
        "Save agent",
        "CLI / model / effort · " +
          (step.a
            ? [step.a, step.model || "default", step.effort]
                .filter(Boolean)
                .join(" / ")
            : "follow current"),
        "Permissions · " + (step.write ? "follow current mode" : "read only"),
        "Replace instructions",
        "Skill · " + (step.skill || "none"),
        ...(existing
          ? ["Duplicate", "Export JSON", "Project notes", "Delete agent"]
          : []),
      ],
      step.instruction,
    );
    if (choice === 0) {
      store(name, step);
      return;
    }
    if (choice === 1) {
      if (
        (await choose("CLI", [
          "Follow current selection",
          "Pin a coding CLI and model",
        ])) === 0
      ) {
        delete step.a;
        delete step.model;
        delete step.effort;
      } else {
        if (!available.length) throw Error("Install a coding CLI with /auth.");
        Object.assign(step, await route("Agent"));
      }
    }
    if (choice === 2)
      step.write =
        (await choose("Agent permissions", [
          "Read only",
          "Allow editing steps under current mode",
        ])) === 1;
    if (choice === 3)
      step.instruction = await text("New instructions", step.instruction);
    if (choice === 4) {
      const list = [...skills.keys()];
      step.skill =
        list[(await choose("Attach a skill", ["None", ...list])) - 1] || "";
    }
    if (choice === 5) {
      name = await nameFor();
      existing = false;
    }
    if (choice === 6) {
      if (access === "plan") throw Error("Leave Plan mode before exporting.");
      const file = name + ".tria-agent.json";
      fs.writeFileSync(
        file,
        exportWorkflow(
          {
            [name]: [
              {
                ...step,
                a: step.a || agent,
                model: step.a ? step.model : db.choices[agent] || "",
                effort: step.a
                  ? step.effort
                  : savedEffort(db, agent, db.choices[agent] || ""),
              },
            ],
          },
          name,
        ),
        { flag: "wx", mode: 0o600 },
      );
      add(
        "Agent exported",
        file + " · includes the resolved CLI and model.",
      );
      return;
    }
    if (choice === 7) {
      const note = await text(
        "Notes for /" + name + " in this project · type clear to remove",
        db.agentNotes?.[name],
      );
      db.agentNotes ??= {};
      if (note === "clear") delete db.agentNotes[name];
      else db.agentNotes[name] = note;
      save();
      add("Project notes", "Updated /" + name);
      return;
    }
    if (choice === 8) {
      if (
        (await choose("Delete /" + name + " from all projects?", [
          "Cancel",
          "Delete",
        ])) === 1
      ) {
        delete library.flows[name];
        library.save();
        add("Agent deleted", "/" + name);
      }
      return;
    }
  }
}

export function parallelProfiles(input, profiles, skills, notes = {}) {
  let task = input.trim();
  const team = Object.create(null);
  while (task.startsWith("@")) {
    const name = task.split(/\s/)[0].slice(1);
    if (
      !Object.hasOwn(profiles, name) ||
      Object.hasOwn(team, name) ||
      Object.keys(team).length >= 3
    )
      throw Error(
        "Choose up to three different agents from /agents. Check @" + name,
      );
    team[name] = { ...profiles[name] };
    task = task.slice(name.length + 1).trim();
  }
  if (!task) throw Error("Include a task after the agent names.");
  for (const [name, profile] of Object.entries(team)) {
    const { custom } = prepareFlow(name, [profile], task, skills)[0];
    profile.instruction = [custom.instruction, notes[name], custom.skill]
      .filter(Boolean)
      .join("\n");
  }
  return { task, team: Object.keys(team).length ? team : null };
}
