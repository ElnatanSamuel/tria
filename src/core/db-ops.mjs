import fs from "node:fs";
import path from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { isLocalPreviewUrl } from "./preview.mjs";
import { resolveTool } from "./process.mjs";
import { policy } from "./project.mjs";

const exec = promisify(execFile);

export function detectDatabases(cwd = process.cwd()) {
  const root = fs.realpathSync(cwd);
  const sqliteFiles = [];
  const walk = (dir, depth) => {
    if (depth > 3 || sqliteFiles.length >= 10) return;
    let entries;
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const ent of entries) {
      if (["node_modules", ".git", "dist", "build", ".next", ".venv"].includes(ent.name))
        continue;
      const full = path.join(dir, ent.name);
      if (ent.isDirectory()) walk(full, depth + 1);
      else if (ent.isFile() && /\.(?:db|sqlite|sqlite3)$/i.test(ent.name))
        sqliteFiles.push(path.relative(root, full));
    }
  };
  walk(root, 0);
  const has = (f) => fs.existsSync(path.join(root, f));
  const orms = [];
  if (has("prisma/schema.prisma")) orms.push("Prisma (prisma/schema.prisma)");
  if (has("drizzle.config.ts") || has("drizzle.config.js") || has("drizzle.config.mjs"))
    orms.push("Drizzle");
  if (has("alembic.ini")) orms.push("Alembic");
  if (has("migrations") || has("prisma/migrations")) orms.push("SQL/ORM migrations");
  if (has("docker-compose.yml") || has("docker-compose.yaml") || has("compose.yml"))
    orms.push("Docker Compose");

  return {
    sqliteFiles,
    hasPostgresEnv: Boolean(process.env.DATABASE_URL && resolveTool("psql")),
    hasDatabaseUrl: Boolean(process.env.DATABASE_URL),
    orms,
  };
}

export function isReadOnlySql(sql) {
  const clean = String(sql || "").trim().replace(/;+\s*$/, "");
  if (!clean || clean.includes(";")) return false;
  if (/^PRAGMA\b/i.test(clean) && clean.includes("=")) return false;
  if (!/^(?:SELECT|PRAGMA|EXPLAIN|WITH)\b/i.test(clean)) return false;
  return !/\b(?:INSERT|UPDATE|DELETE|DROP|ALTER|CREATE|TRUNCATE|REPLACE|ATTACH|DETACH|VACUUM)\b/i.test(
    clean,
  );
}

function resolveSqlitePath(cwd, rel) {
  const root = fs.realpathSync(cwd);
  const target = path.resolve(root, rel);
  const real = fs.realpathSync(target);
  if (real !== root && !real.startsWith(root + path.sep))
    throw Error("Database file must be inside the current project.");
  if (policy().blocked(real))
    throw Error("Database file is excluded by .triaignore.");
  if (!/\.(?:db|sqlite|sqlite3)$/i.test(real))
    throw Error("Choose a .db / .sqlite / .sqlite3 file.");
  return real;
}

export async function inspectDbSchema(cwd, target) {
  if (target === "postgres") {
    if (!process.env.DATABASE_URL || !resolveTool("psql"))
      throw Error("DATABASE_URL and psql are required for Postgres inspection.");
    const { stdout } = await exec(
      "psql",
      [
        "-X",
        "-At",
        "-F",
        "|",
        "-c",
        "SELECT table_name, column_name, data_type FROM information_schema.columns WHERE table_schema = 'public' ORDER BY table_name, ordinal_position LIMIT 200",
      ],
      {
        cwd,
        env: {
          ...process.env,
          PGDATABASE: process.env.DATABASE_URL,
          PGCONNECT_TIMEOUT: "5",
          PGOPTIONS: "-c default_transaction_read_only=on",
        },
        timeout: 8000,
      },
    );
    const tables = new Map();
    for (const line of stdout.split("\n").filter(Boolean)) {
      const [tbl, col, type] = line.split("|");
      if (!tables.has(tbl)) tables.set(tbl, []);
      tables.get(tbl).push(`${col} (${type})`);
    }
    return [...tables.entries()].map(([name, columns]) => ({ name, columns }));
  }
  const { DatabaseSync } = await import("node:sqlite");
  const file = resolveSqlitePath(cwd, target);
  const db = new DatabaseSync(file, { readOnly: true });
  try {
    const tables = db
      .prepare(
        "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name",
      )
      .all();
    return tables.map((t) => {
      const safeName = String(t.name).replaceAll('"', '""');
      const cols = db.prepare(`PRAGMA table_info("${safeName}")`).all();
      const count = db.prepare(`SELECT COUNT(*) AS n FROM "${safeName}"`).get()?.n ?? 0;
      return {
        name: t.name,
        rows: count,
        columns: cols.map((c) => `${c.name} (${c.type || "any"}${c.pk ? ", PK" : ""})`),
      };
    });
  } finally {
    db.close();
  }
}

export function rowsToMarkdownTable(rows) {
  if (!rows.length) return "_0 rows returned._";
  const cols = Object.keys(rows[0]);
  const esc = (v) => String(v ?? "NULL").replaceAll("|", "\\|").replace(/[\r\n]+/g, " ").slice(0, 80);
  const head = "| " + cols.join(" | ") + " |";
  const sep = "| " + cols.map(() => "---").join(" | ") + " |";
  const body = rows.slice(0, 50).map((r) => "| " + cols.map((c) => esc(r[c])).join(" | ") + " |");
  return [head, sep, ...body, ...(rows.length > 50 ? ["", `_Showing 50 of ${rows.length} rows._`] : [])].join("\n");
}

export async function runDbQuery(cwd, target, sql, { access = "manual", allowWrite = false } = {}) {
  const clean = String(sql || "").trim();
  if (!clean) throw Error("Enter a SQL query.");
  const readOnly = isReadOnlySql(clean);
  if (!readOnly && (access === "plan" || !allowWrite))
    throw Error("Only read-only SELECT / PRAGMA / EXPLAIN queries are allowed without write confirmation.");

  if (target === "postgres") {
    if (!process.env.DATABASE_URL || !resolveTool("psql"))
      throw Error("DATABASE_URL and psql are required.");
    const { stdout } = await exec(
      "psql",
      ["-X", "-At", "-F", "\t", "-c", clean],
      {
        cwd,
        env: {
          ...process.env,
          PGDATABASE: process.env.DATABASE_URL,
          PGCONNECT_TIMEOUT: "5",
          ...(readOnly ? { PGOPTIONS: "-c default_transaction_read_only=on" } : {}),
        },
        timeout: 10000,
        maxBuffer: 2 * 1024 * 1024,
      },
    );
    const lines = stdout.split("\n").filter(Boolean);
    const rows = lines.map((line) =>
      Object.fromEntries(line.split("\t").map((v, i) => [`col_${i + 1}`, v])),
    );
    return {
      markdown: lines.length ? rowsToMarkdownTable(rows) : "_Query completed._",
      rowCount: rows.length,
    };
  }

  const { DatabaseSync } = await import("node:sqlite");
  const file = resolveSqlitePath(cwd, target);
  const db = new DatabaseSync(file, { readOnly });
  try {
    if (readOnly) {
      const rows = db.prepare(clean).all();
      return { markdown: rowsToMarkdownTable(rows), rowCount: rows.length };
    }
    const info = db.prepare(clean).run();
    return { markdown: `Updated ${info.changes ?? 0} row(s).`, rowCount: info.changes ?? 0 };
  } finally {
    db.close();
  }
}

export async function testLocalEndpoint(url, { method = "GET", body = "" } = {}) {
  if (!isLocalPreviewUrl(url))
    throw Error("Endpoint tester only allows http://localhost or 127.0.0.1 URLs.");
  const m = String(method || "GET").toUpperCase();
  if (!["GET", "POST", "PUT", "PATCH", "DELETE"].includes(m))
    throw Error("Unsupported HTTP method.");
  const res = await fetch(url, {
    method: m,
    redirect: "error",
    signal: AbortSignal.timeout(10000),
    ...(body && m !== "GET"
      ? { headers: { "Content-Type": "application/json" }, body }
      : {}),
  });
  const text = (await res.text().catch(() => "")).slice(0, 4000);
  return { status: res.status, ok: res.ok, body: text };
}
