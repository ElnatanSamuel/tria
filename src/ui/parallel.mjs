import path from "node:path";
import { routePicker } from "./workflows.mjs";
import { parallelProfiles } from "./specialists.mjs";
import { schedule } from "../core/parallel.mjs";

export function estimateComplexity(task, paths = []) {
  const text = String(task || "");
  if (
    paths.length >= 3 ||
    text.length > 260 ||
    /\b(refactor|rewrite|migrate|redesign|architect(?:ure)?|security|audit|auth|database|schema|concurrency|parallel)\b/i.test(
      text,
    )
  ) {
    return {
      weight: 2,
      tier: "Heavy",
      effort: "high",
      reason: paths.length >= 3 ? `${paths.length} target paths` : "complex scope",
    };
  }
  if (
    paths.length <= 1 &&
    /\b(typo|rename|copy|comment|docstring|format|lint|readme|changelog|css|style|color|icon|label)\b/i.test(
      text,
    )
  ) {
    return {
      weight: 0,
      tier: "Light",
      effort: "low",
      reason: "small targeted edit",
    };
  }
  return {
    weight: 1,
    tier: "Normal",
    effort: "medium",
    reason: "standard task",
  };
}

export function taskPaths(task, paths) {
  const tokens = paths
    ? paths.split(",")
    : task
        .replaceAll("\\", "/")
        .match(/[\w./-]+/g)
        ?.filter((t) => /\w\.\w|\w\//.test(t)) || [];
  return [
    ...new Set(
      tokens
        .filter((t) => t.trim())
        .map((t) =>
          path.normalize(t.trim().replace(/(\w)\.$/, "$1")).replace(/\/$/, ""),
        )
        .map((t) =>
          process.platform === "win32"
            ? t.replaceAll("\\", "/").toLowerCase()
            : t,
        )
        .filter((t) => t && !path.isAbsolute(t) && !t.startsWith("..")),
    ),
  ];
}

export async function parallelMenu({
  arg,
  db,
  ask,
  work,
  available,
  specialists,
  skills,
}) {
  if (!available.length) throw Error("Install a coding CLI first.");
  const choose = (title, items, details) => ask({ title, items, details });
  const text = (title, details) => ask({ title, details, free: true });
  const route = routePicker(db, ask, work, available);
  const jobs = [];
  const labels = () =>
    jobs.map((j, i) =>
      [
        i + 1 + ". " + j.task.slice(0, 45),
        j.a,
        j.model || "default",
        j.effort,
        j.weight === 2 ? "Heavy" : j.weight === 0 ? "Light" : "Normal",
      ]
        .filter(Boolean)
        .join(" · "),
    );
  let pending = arg;
  for (;;) {
    const actions = ["+ Add another task"];
    if (jobs.length >= 2) actions.push("Review and run");
    actions.push("Cancel");
    const choice = jobs.length
      ? await choose(
          "Parallel · " + jobs.length + " drafted · nothing running",
          [...actions, ...labels()],
          jobs.length === 1
            ? "Add a second task to run in parallel. Select the draft below to edit it."
            : "Select a draft to set paths or priority. Shared files wait for the heavier task.",
        )
      : 0;
    if (actions[choice] === "Cancel") return;
    const index = choice === 0 ? jobs.length : choice - actions.length;
    if (actions[choice] === "Review and run") {
      const team = Object.fromEntries(
        jobs.map((j, i) => ["Task-" + (i + 1), j]),
      );
      const plan = schedule(Object.keys(team), team);
      const summary = plan
        .map(({ a, wait }) => {
          const j = team[a];
          return (
            a +
            " · " +
            j.a +
            " / " +
            (j.model || "default") +
            (j.effort ? " · " + j.effort : "") +
            " · " +
            (j.write ? "current mode" : "read") +
            "\n" +
            j.task +
            "\n" +
            (j.paths.join(", ") || "No detected paths") +
            (wait.length
              ? " · waits for " + wait.join(", ")
              : " · starts immediately")
          );
        })
        .join("\n\n");
      if (
        (await choose(
          "Parallel · review schedule",
          ["Continue to permissions", "Back"],
          summary,
        )) !== 0
      )
        continue;
      return {
        team,
        task: jobs.map((j, i) => "Task-" + (i + 1) + ": " + j.task).join("\n"),
        picked: plan.map((x) => x.a),
      };
    }
    if (index === jobs.length) {
      const task =
        pending ||
        (await text(
          "Parallel · Task " + (index + 1) + " · what should it do?",
          "Include file paths to detect overlaps. Optional prefix: @senior-qa",
        ));
      pending = "";
      const parsed = parallelProfiles(task, specialists, skills, db.agentNotes);
      if (parsed.team && Object.keys(parsed.team).length > 1)
        throw Error("Choose one specialist per task.");
      const profile = Object.values(parsed.team || {})[0];
      const paths = taskPaths(parsed.task);
      const suggestion = estimateComplexity(parsed.task, paths);
      const suggestedAgent =
        available.includes(db.roles?.code?.a)
          ? db.roles.code.a
          : available.includes(db.lastAgent)
            ? db.lastAgent
            : available[0];
      const suggestedRoute = {
        a: suggestedAgent,
        model: db.choices?.[suggestedAgent] || "",
        effort: suggestion.effort,
      };
      const selection =
        profile && available.includes(profile.a)
          ? (await choose("Use specialist settings?", [
              "Use " +
                profile.a +
                " / " +
                (profile.model || "default") +
                (profile.effort ? " · " + profile.effort : ""),
              "Choose CLI, model and effort",
            ])) === 0
            ? profile
            : await route("Task " + (index + 1))
          : (await choose(
              "Task " + (index + 1) + " · Suggested: " + suggestion.tier,
              [
                "Use suggested · " +
                  suggestedRoute.a +
                  " / " +
                  (suggestedRoute.model || "default") +
                  " · " +
                  suggestedRoute.effort +
                  " (" +
                  suggestion.reason +
                  ")",
                "Choose CLI, model and effort",
              ],
            )) === 0
            ? suggestedRoute
            : await route("Task " + (index + 1));
      jobs.push({
        write: true,
        instruction: "",
        ...profile,
        ...selection,
        task: parsed.task,
        paths,
        weight: suggestion.weight,
      });
      continue;
    }
    const job = jobs[index];
    const edit = await choose(
      "Task " + (index + 1),
      [
        "Change CLI, model and effort",
        "Set files or folders",
        "Set workload · heavier runs first",
        "Replace task text",
        "Remove task",
        "Back",
      ],
      job.task + "\nScope: " + (job.paths.join(", ") || "none"),
    );
    if (edit === 0) Object.assign(job, await route("Task " + (index + 1)));
    if (edit === 1)
      job.paths = taskPaths(
        "",
        await text(
          "Project paths separated by commas",
          "Example: src/ui, README.md",
        ),
      );
    if (edit === 2)
      job.weight = 2 - (await choose("Workload", ["Heavy", "Normal", "Light"]));
    if (edit === 3) {
      job.task = await text("New task", job.task);
      job.paths = taskPaths(job.task);
    }
    if (edit === 4) jobs.splice(index, 1);
  }
}
