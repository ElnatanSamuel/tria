import { conditionFields } from "./conditions.mjs";
import { withFileLock } from "./desktop-history.mjs";
import { writeAtomic } from "./write-atomic.mjs";
import fs from "node:fs";
import path from "node:path";

const write = (file, flows) =>
  writeAtomic(file, JSON.stringify(flows, null, 2), 0o600);
function read(file) {
  const flows = JSON.parse(fs.readFileSync(file, "utf8"));
  if (
    !flows ||
    Array.isArray(flows) ||
    typeof flows !== "object" ||
    Object.values(flows).some((steps) => !Array.isArray(steps))
  )
    throw Error("Invalid workflow library: " + file);
  return flows;
}
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

export function workflowStore(home, current) {
  const file = path.join(home, "workflows.json");
  if (!fs.existsSync(file)) {
    withFileLock(file + ".lock", () => {
      if (fs.existsSync(file)) return;
      // Import definitions only. Older project files stay intact until their next save.
      const flows = Object.create(null);
      const sources = fs
        .readdirSync(home, { withFileTypes: true })
        .filter((e) => e.isFile() && /^[a-f0-9]{64}\.json$/.test(e.name))
        .map((e) => path.join(home, e.name))
        .sort();
      for (const source of [current, ...sources.filter((f) => f !== current)]) {
        if (!sources.includes(source)) continue;
        let legacy;
        try {
          legacy = JSON.parse(fs.readFileSync(source, "utf8")).flows;
        } catch {
          continue;
        }
        for (const [name, steps] of Object.entries(legacy || {})) {
          if (!/^[a-z][a-z0-9-]{0,39}$/.test(name) || !Array.isArray(steps))
            continue;
          let key = name;
          for (
            let i = 2;
            Object.hasOwn(flows, key) && !same(flows[key], steps);
            i++
          ) {
            const suffix = "-" + i;
            key = name.slice(0, 40 - suffix.length) + suffix;
          }
          flows[key] = steps;
        }
      }
      write(file, flows);
    });
  }
  return definitionStore(file);
}

export function definitionStore(file, defaults = {}) {
  const lock = file + ".lock";
  if (!fs.existsSync(file)) {
    withFileLock(lock, () => {
      if (!fs.existsSync(file)) write(file, defaults);
    });
  }
  let base = read(file);
  const flows = structuredClone(base);
  function refresh(next = read(file)) {
    for (const name of Object.keys(flows)) delete flows[name];
    Object.assign(flows, structuredClone(next));
    base = next;
  }
  function save() {
    if (same(base, flows)) return;
    withFileLock(lock, () => {
      const latest = read(file);
      const get = (obj, k) => (Object.hasOwn(obj, k) ? obj[k] : undefined);
      for (const name of new Set([...Object.keys(base), ...Object.keys(flows)])) {
        if (same(get(base, name), get(flows, name))) continue;
        if (
          !same(get(base, name), get(latest, name)) &&
          !same(get(flows, name), get(latest, name))
        ) {
          refresh(latest);
          throw Error(
            "/" +
              name +
              " changed in another window. Reopen the menu before editing.",
          );
        }
        if (Object.hasOwn(flows, name)) latest[name] = flows[name];
        else delete latest[name];
      }
      write(file, latest);
      refresh(latest);
    });
  }
  return { flows, save, refresh };
}

export function exportWorkflow(flows, name) {
  const key = String(name || "").replace(/^\//, "").trim();
  if (!Object.hasOwn(flows, key))
    throw Error("Unknown workflow: /" + key);
  return JSON.stringify(
    { version: 1, name: key, steps: flows[key] },
    null,
    2,
  );
}

export function parseWorkflowImport(raw, allowedAgents) {
  const data = JSON.parse(raw);
  const name = String(data?.name || "").replace(/^\//, "").trim();
  const steps = data?.steps;
  if (
    !/^[a-z][a-z0-9-]{0,39}$/.test(name) ||
    name === "prototype" ||
    Object.hasOwn(Object.prototype, name)
  )
    throw Error("Invalid workflow name in import file.");
  if (!Array.isArray(steps) || !steps.length || steps.length > 20)
    throw Error("Import file must include 1 to 20 workflow steps.");
  for (const [i, step] of steps.entries()) {
    if (!step || typeof step !== "object" || !step.a || typeof step.instruction !== "string")
      throw Error("Invalid step #" + (i + 1) + " in import file.");
    if (allowedAgents && !allowedAgents.includes(String(step.a)))
      throw Error("Unknown agent in step #" + (i + 1) + ": " + step.a);
  }
  return {
    name,
    steps: steps.map((s) => ({
      a: String(s.a),
      model: s.model ? String(s.model) : "",
      effort: s.effort ? String(s.effort) : "",
      skill: s.skill ? String(s.skill) : "",
      instruction: s.instruction,
      write: Boolean(s.write),
      ...conditionFields(s),
    })),
  };
}
