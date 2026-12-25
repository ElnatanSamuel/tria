import {
  detectDatabases,
  inspectDbSchema,
  runDbQuery,
  testLocalEndpoint,
} from "../core/db-ops.mjs";

export async function dbMenu({ arg = "", ask, add, access, cwd = process.cwd() }) {
  const info = detectDatabases(cwd);
  const targets = [
    ...info.sqliteFiles,
    ...(info.hasPostgresEnv ? ["postgres"] : []),
  ];
  const cleanArg = String(arg || "").trim();
  if (cleanArg === "schema" && targets.length) {
    const schema = await inspectDbSchema(cwd, targets[0]);
    const text = schema.length
      ? schema.map((t) => `**${t.name}**${t.rows !== undefined ? ` (${t.rows} rows)` : ""}: ${t.columns.join(", ")}`).join("\n")
      : "No tables found.";
    return add("DB Schema · " + targets[0], text, true);
  }
  if (cleanArg.startsWith("query ") && targets.length) {
    const res = await runDbQuery(cwd, targets[0], cleanArg.slice(6), { access });
    return add("Query · " + targets[0], res.markdown, true);
  }

  const actions = [
    "Inspect database schema",
    "Run read-only SQL query",
    "Test local HTTP endpoint",
    "Close",
  ];
  const summary = [
    "SQLite files: " + (info.sqliteFiles.join(", ") || "none"),
    "Postgres (DATABASE_URL + psql): " + (info.hasPostgresEnv ? "ready" : info.hasDatabaseUrl ? "DATABASE_URL set (install psql)" : "not configured"),
    "ORM / Stack: " + (info.orms.join(", ") || "none detected"),
  ].join("\n");
  const choice = await ask({
    title: "Database & Backend Workbench",
    details: summary,
    items: actions,
  });
  if (choice === null || choice === actions.length - 1) return;
  if (choice === 0 || choice === 1) {
    if (!targets.length) return add("Database", "No local SQLite files or Postgres DATABASE_URL found.");
    let target = targets[0];
    if (targets.length > 1) {
      const idx = await ask({ title: "Choose database", items: targets });
      if (idx === null) return;
      target = targets[idx];
    }
    if (choice === 0) {
      const schema = await inspectDbSchema(cwd, target);
      const text = schema.length
        ? schema.map((t) => `**${t.name}**${t.rows !== undefined ? ` (${t.rows} rows)` : ""}: ${t.columns.join(", ")}`).join("\n")
        : "No tables found.";
      return add("DB Schema · " + target, text, true);
    }
    const sql = await ask({ title: `Read-only SQL (${target})`, free: true });
    if (!sql) return;
    const res = await runDbQuery(cwd, target, sql, { access });
    return add("Query · " + target, res.markdown, true);
  }
  if (choice === 2) {
    const url = await ask({ title: "Local URL (e.g. http://localhost:3000/api/health)", free: true });
    if (!url) return;
    const res = await testLocalEndpoint(url);
    return add(`HTTP ${res.status}`, "```\n" + res.body + "\n```", true);
  }
}
