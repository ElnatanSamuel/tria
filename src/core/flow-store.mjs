import fs from "node:fs";
import path from "node:path";

function write(file, flows) {
  const temp = file + "." + crypto.randomUUID();
  fs.writeFileSync(temp, JSON.stringify(flows, null, 2), {
    flag: "wx",
    mode: 0o600,
  });
  fs.renameSync(temp, file);
}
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
    const latest = read(file);
    for (const name of new Set([...Object.keys(base), ...Object.keys(flows)])) {
      if (same(base[name], flows[name])) continue;
      if (!same(base[name], latest[name]) && !same(flows[name], latest[name])) {
        refresh(latest);
        throw Error(
          "/" +
            name +
            " changed in another window. Reopen /workflows before editing.",
        );
      }
      if (Object.hasOwn(flows, name)) latest[name] = flows[name];
      else delete latest[name];
    }
    write(file, latest);
    refresh(latest);
  }
  return { flows, save, refresh };
}
