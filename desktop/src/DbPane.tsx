import { useEffect, useState } from "react";
import { Message as MarkdownPreview } from "./Message";
import type { StudioCall } from "./studioTypes";

export function DbPane({
  call,
  onOpenFile,
}: {
  call: StudioCall;
  onOpenFile?: (path: string) => void;
}) {
  const [dbOverview, setDbOverview] = useState<{
    sqliteFiles: string[];
    hasPostgresEnv: boolean;
    hasDatabaseUrl: boolean;
    orms: string[];
  } | null>(null);
  const [dbTarget, setDbTarget] = useState("");
  const [dbSchema, setDbSchema] = useState<{ name: string; rows?: number; columns: string[] }[]>([]);
  const [dbSql, setDbSql] = useState("SELECT 1 AS ok");
  const [dbOutput, setDbOutput] = useState("");
  const [dbBusy, setDbBusy] = useState(false);
  const [httpUrl, setHttpUrl] = useState("http://localhost:3000/api/health");
  const [httpOut, setHttpOut] = useState("");

  const refreshDb = async () => {
    setDbBusy(true);
    try {
      const ov = await call<{
        sqliteFiles: string[];
        hasPostgresEnv: boolean;
        hasDatabaseUrl: boolean;
        orms: string[];
      }>("db.overview");
      setDbOverview(ov);
      const first = ov.sqliteFiles[0] || (ov.hasPostgresEnv ? "postgres" : "");
      if (first && !dbTarget) setDbTarget(first);
    } catch (e) {
      setDbOutput(String(e));
    } finally {
      setDbBusy(false);
    }
  };

  useEffect(() => {
    void refreshDb();
  }, []);

  return (
    <div style={{ padding: 12, overflow: "auto", flex: 1, display: "flex", flexDirection: "column", gap: 12, fontSize: 12 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
        <strong>Database & Backend</strong>
        <button type="button" className="studio-btn sm" disabled={dbBusy} onClick={() => void refreshDb()}>
          {dbBusy ? "Loading…" : "Refresh"}
        </button>
      </div>
      {dbOverview && (
        <div style={{ opacity: 0.78 }}>
          ORMs: {dbOverview.orms.join(", ") || "none"} · Postgres:{" "}
          {dbOverview.hasPostgresEnv ? "ready" : dbOverview.hasDatabaseUrl ? "URL set (needs psql)" : "off"}
        </div>
      )}
      <div style={{ display: "flex", gap: 6 }}>
        <select
          className="studio-select"
          style={{ flex: 1, fontSize: 12 }}
          aria-label="Database target"
          value={dbTarget}
          onChange={(e) => setDbTarget(e.target.value)}
        >
          <option value="">Choose database…</option>
          {(dbOverview?.sqliteFiles || []).map((f) => (
            <option key={f} value={f}>{f}</option>
          ))}
          {dbOverview?.hasPostgresEnv && <option value="postgres">Postgres (DATABASE_URL)</option>}
        </select>
        <button
          type="button"
          className="studio-btn sm"
          disabled={dbBusy || !dbTarget}
          onClick={() => {
            setDbBusy(true);
            void call<typeof dbSchema>("db.schema", { target: dbTarget })
              .then((rows) => setDbSchema(rows || []))
              .catch((e) => setDbOutput(String(e)))
              .finally(() => setDbBusy(false));
          }}
        >
          Schema
        </button>
      </div>
      {!!dbSchema.length && (
        <div style={{ maxHeight: 160, overflow: "auto", display: "grid", gap: 6 }}>
          {dbSchema.map((t) => (
            <div key={t.name} style={{ padding: "6px 8px", borderRadius: 6, background: "rgba(255,255,255,0.04)" }}>
              <strong>{t.name}</strong> {t.rows !== undefined ? `(${t.rows})` : ""}
              <div style={{ opacity: 0.75, fontSize: 11 }}>{t.columns.join(", ")}</div>
            </div>
          ))}
        </div>
      )}
      <div style={{ display: "grid", gap: 6 }}>
        <textarea
          className="studio-input"
          rows={2}
          aria-label="Read-only SQL query"
          value={dbSql}
          onChange={(e) => setDbSql(e.target.value)}
        />
        <button
          type="button"
          className="studio-btn sm"
          disabled={dbBusy || !dbTarget || !dbSql.trim()}
          onClick={() => {
            setDbBusy(true);
            void call<{ markdown: string }>("db.query", { target: dbTarget, sql: dbSql })
              .then((r) => setDbOutput(r.markdown))
              .catch((e) => setDbOutput(String(e)))
              .finally(() => setDbBusy(false));
          }}
        >
          Run read-only SQL
        </button>
      </div>
      {dbOutput && <MarkdownPreview text={dbOutput} open={(p) => onOpenFile?.(p)} />}
      <div style={{ display: "grid", gap: 6, borderTop: "1px solid rgba(255,255,255,0.08)", paddingTop: 10 }}>
        <strong>Local HTTP Tester</strong>
        <div style={{ display: "flex", gap: 6 }}>
          <input
            className="studio-input"
            style={{ flex: 1, fontSize: 12 }}
            aria-label="Local HTTP endpoint"
            value={httpUrl}
            onChange={(e) => setHttpUrl(e.target.value)}
          />
          <button
            type="button"
            className="studio-btn sm"
            disabled={dbBusy || !httpUrl.trim()}
            onClick={() => {
              setDbBusy(true);
              void call<{ status: number; body: string }>("db.httpTest", { url: httpUrl })
                .then((r) => setHttpOut(`HTTP ${r.status}\n${r.body}`))
                .catch((e) => setHttpOut(String(e)))
                .finally(() => setDbBusy(false));
            }}
          >
            GET
          </button>
        </div>
        {httpOut && <pre style={{ margin: 0, maxHeight: 140, overflow: "auto", fontSize: 11 }}>{httpOut}</pre>}
      </div>
    </div>
  );
}
