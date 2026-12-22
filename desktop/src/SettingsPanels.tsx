import { useEffect, useState } from "react";
import type { StudioCall, StudioSnapshot } from "./studioTypes";
type Props = {
  call: StudioCall;
  studio: StudioSnapshot;
  locked: boolean;
  flash: (text: string, error?: boolean) => void;
};

export function ApprovalForm({ call, flash, locked }: Props) {
  const [open, toggle] = useState(false),
    [command, edit] = useState(""),
    [scope, choose] = useState("session"),
    [busy, setBusy] = useState(false);
  async function save() {
    setBusy(true);
    try {
      await call("approvals.add", { command, scope });
      edit("");
      toggle(false);
      choose("session");
      flash("Approval saved");
    } catch (e) {
      flash(String(e), true);
    } finally {
      setBusy(false);
    }
  }
  return open ? (
    <div className="st-item stack">
      <strong>Allow an exact command</strong>
      <input
        autoFocus
        aria-label="Exact command"
        placeholder="git status"
        className="studio-input"
        maxLength={500}
        value={command}
        onChange={(e) => edit(e.target.value)}
      />
      <small className="studio-hint">
        Tria will approve this exact command, including its arguments, without
        asking again. Only save commands you trust.
      </small>
      <div className="studio-row">
        <select
          aria-label="Approval duration"
          className="studio-select"
          value={scope}
          onChange={(e) => choose(e.target.value)}
        >
          <option value="session">This session</option>
          <option value="always">This project</option>
        </select>
        <i />
        <button className="studio-btn sm" onClick={() => toggle(false)}>
          Cancel
        </button>
        <button
          className="studio-btn primary sm"
          disabled={!command.trim() || locked || busy}
          onClick={save}
        >
          Save approval
        </button>
      </div>
    </div>
  ) : (
    <div className="st-item">
      <button
        className="studio-btn sm"
        disabled={locked}
        onClick={() => toggle(true)}
      >
        Add approval
      </button>
    </div>
  );
}

export function Pins({ call, flash, studio }: Props) {
  const [draft, edit] = useState(""),
    [busy, setBusy] = useState(false);
  const pins = studio.settings.pins;
  async function change(index?: number) {
    setBusy(true);
    try {
      if (index === undefined) {
        await call("pins.add", { note: draft });
        edit("");
      } else await call("pins.remove", { index, note: pins[index] });
      flash(index === undefined ? "Note pinned" : "Note removed");
    } catch (e) {
      flash(String(e), true);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="st-group">
      <div className="st-item stack">
        <div className="st-item-info">
          <strong>Pinned notes · {pins.length}/5</strong>
          <small>
            Tria includes these notes with future requests in this chat. Each
            note adds to the input tokens.
          </small>
        </div>
        {pins.length < 5 ? (
          <>
            <textarea
              className="studio-textarea"
              aria-label="New pinned note"
              placeholder="For example, use pnpm for this project."
              maxLength={500}
              value={draft}
              onChange={(e) => edit(e.target.value)}
            />
            <div className="studio-row spread">
              <small className="studio-hint">
                {draft.length}/500 characters
              </small>
              <button
                className="studio-btn primary sm"
                disabled={!draft.trim() || busy}
                onClick={() => change()}
              >
                Pin note
              </button>
            </div>
          </>
        ) : (
          <small>Delete a note to pin another one.</small>
        )}
      </div>
      {pins.map((note, i) => (
        <div key={i} className="st-item">
          <span className="pin-text">{note}</span>
          <button
            className="studio-btn sm"
            disabled={busy}
            aria-label={"Delete note " + (i + 1)}
            onClick={() => change(i)}
          >
            Delete
          </button>
        </div>
      ))}
    </div>
  );
}

type Exclusions = {
  original: string | null;
  content: string;
  starter: string;
  protectedPaths: string[];
};
export function IgnoreEditor({ call, flash, locked, studio }: Props) {
  const [file, setFile] = useState<Exclusions>(),
    [draft, edit] = useState(""),
    [busy, setBusy] = useState(false);
  const plan = studio.settings.mode === "plan";
  async function load(save = false) {
    setBusy(true);
    try {
      const res = await call<Exclusions>(
        save ? "ignore.write" : "ignore.read",
        save ? { content: draft, original: file?.original } : {},
      );
      setFile(res);
      edit(res.content);
      if (save) flash("Exclusions saved");
    } catch (e) {
      flash(String(e), true);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="st-group">
      <div className="st-item">
        <div className="st-item-info">
          <strong>Exclude paths (.triaignore)</strong>
          <small>
            Skip matching files in Tria’s project tree and previews. Native CLIs
            have separate access controls.
          </small>
        </div>
        <button
          className="studio-btn sm"
          disabled={busy}
          onClick={() => (file ? setFile(undefined) : load())}
        >
          {file ? "Cancel" : "Edit exclusions"}
        </button>
      </div>
      {file && (
        <div className="st-item stack">
          <small>
            One pattern per line. Delete lines to include those paths again.
            Tria also reads .gitignore.
          </small>
          <textarea
            className="studio-textarea studio-mono"
            aria-label="Excluded paths"
            style={{ height: 205 }}
            value={draft}
            readOnly={plan}
            onChange={(e) => edit(e.target.value)}
          />
          <small className="studio-hint">
            Always protected by Tria · {file.protectedPaths.join("　")}
          </small>
          {plan ? (
            <small>Leave Plan mode to save exclusions.</small>
          ) : (
            <div className="studio-row">
              <button
                className="studio-btn sm"
                onClick={() => edit(file.starter)}
              >
                Restore defaults
              </button>
              <button className="studio-btn sm" onClick={() => edit("")}>
                Clear list
              </button>
              <i />
              <button
                className="studio-btn primary sm"
                disabled={locked || busy}
                onClick={() => load(true)}
              >
                Save exclusions
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
type WindowInfo = {
  rateLimitType: string;
  resetsAt: number;
  utilization?: number;
  status?: string;
};
type Group = {
  name: string;
  rows: { label: string; pct: number; reset: string }[];
};
export const LIMITS_KEY = "tria.usage.limits";
export const LIMIT_WARN_KEY = "tria.usage.limitWarn";
export type StoredLimit = { data: Group[] | string; at: number };
export type LimitWarnConfig = {
  enabled: boolean;
  window: "daily" | "weekly";
  threshold: number;
};
export function readStoredLimits(): Record<string, StoredLimit> {
  try {
    return JSON.parse(localStorage.getItem(LIMITS_KEY) || "{}") || {};
  } catch {
    return {};
  }
}
export function writeStoredLimit(provider: string, data: Group[] | string) {
  const next = { ...readStoredLimits(), [provider]: { data, at: Date.now() } };
  try {
    localStorage.setItem(LIMITS_KEY, JSON.stringify(next));
  } catch {}
  window.dispatchEvent(new Event("tria:limits"));
  return next;
}
export function readLimitWarn(): LimitWarnConfig {
  try {
    const raw = JSON.parse(localStorage.getItem(LIMIT_WARN_KEY) || "{}");
    const threshold = Number(raw.threshold);
    return {
      enabled: raw.enabled !== false,
      window: raw.window === "weekly" ? "weekly" : "daily",
      threshold:
        Number.isFinite(threshold) && threshold > 0 && threshold < 100
          ? threshold
          : 10,
    };
  } catch {
    return { enabled: true, window: "daily", threshold: 10 };
  }
}
export function writeLimitWarn(next: LimitWarnConfig) {
  try {
    localStorage.setItem(LIMIT_WARN_KEY, JSON.stringify(next));
  } catch {}
  window.dispatchEvent(new Event("tria:limits"));
}
function matchWindow(label: string, win: "daily" | "weekly") {
  return win === "daily"
    ? /daily|day|24h|5h|five/i.test(label)
    : /weekly|week|7d|seven/i.test(label);
}
const PROVIDER_LABELS: Record<string, string> = {
  agy: "Antigravity",
  codex: "Codex",
  claude: "Claude Code",
  gemini: "Gemini",
  free: "Custom Gateway",
};
export function getLowLimitWarning(
  providers: string[] = [],
  claude?: WindowInfo,
): { provider: string; label: string; pct: number; reset: string } | null {
  const cfg = readLimitWarn();
  if (!cfg.enabled || cfg.threshold <= 0) return null;
  const stored = readStoredLimits();
  const list = [...new Set(providers.filter(Boolean))];
  let lowest: { provider: string; label: string; pct: number; reset: string } | null = null;
  for (const id of list) {
    const name = PROVIDER_LABELS[id] || id;
    if (id === "claude" && claude) {
      const label = claude.rateLimitType.replaceAll("_", " ");
      if (
        matchWindow(label, cfg.window) &&
        typeof claude.utilization === "number" &&
        claude.utilization >= 0 &&
        claude.utilization <= 1
      ) {
        const pct = Math.round(100 * (1 - claude.utilization));
        if (pct < cfg.threshold && (!lowest || pct < lowest.pct)) {
          const reset = claude.resetsAt
            ? " · resets " +
              new Date(claude.resetsAt * 1000).toLocaleString("en", {
                month: "short",
                day: "numeric",
                hour: "2-digit",
                minute: "2-digit",
                hour12: false,
              })
            : "";
          lowest = { provider: name, label, pct, reset };
        }
      }
      continue;
    }
    const entry = stored[id]?.data;
    if (!Array.isArray(entry)) continue;
    for (const group of entry) {
      for (const row of group.rows) {
        if (
          matchWindow(row.label, cfg.window) &&
          row.pct < cfg.threshold &&
          (!lowest || row.pct < lowest.pct)
        ) {
          lowest = { provider: name, label: row.label, pct: row.pct, reset: row.reset };
        }
      }
    }
  }
  return lowest;
}
export function LimitWarningSetting() {
  const [cfg, setCfg] = useState<LimitWarnConfig>(readLimitWarn);
  const [draft, setDraft] = useState(() => String(readLimitWarn().threshold));
  function save(next: LimitWarnConfig) {
    setCfg(next);
    setDraft(String(next.threshold));
    writeLimitWarn(next);
  }
  return (
    <div className="st-group">
      <div className="st-item stack">
        <div className="studio-row spread">
          <div className="st-item-info">
            <strong>Usage limit warning</strong>
            <small>
              Warn in chat when the active provider’s remaining {cfg.window}{" "}
              limit drops under {cfg.threshold}%.
            </small>
          </div>
          <span className="studio-pill">
            {cfg.enabled
              ? `${cfg.window === "daily" ? "Daily" : "Weekly"} · < ${cfg.threshold}%`
              : "Off"}
          </span>
        </div>
        <div className="studio-row">
          {(["daily", "weekly"] as const).map((w) => (
            <button
              key={w}
              className={`studio-btn sm ${cfg.enabled && cfg.window === w ? "primary" : ""}`}
              onClick={() => save({ ...cfg, enabled: true, window: w })}
            >
              {w === "daily" ? "Daily" : "Weekly"}
            </button>
          ))}
          <button
            className={`studio-btn sm ${!cfg.enabled ? "primary" : ""}`}
            onClick={() => save({ ...cfg, enabled: false })}
          >
            Off
          </button>
          <span className="studio-hint">·</span>
          {[5, 10, 20].map((pct) => (
            <button
              key={pct}
              className={`studio-btn sm ${cfg.enabled && cfg.threshold === pct ? "primary" : ""}`}
              onClick={() => save({ ...cfg, enabled: true, threshold: pct })}
            >
              {pct}%
            </button>
          ))}
          <input
            className="studio-input"
            style={{ width: 64, textAlign: "center" }}
            type="number"
            min={1}
            max={99}
            aria-label="Limit warning threshold"
            placeholder="10"
            value={draft}
            onChange={(e) => {
              setDraft(e.target.value);
              const n = Math.round(Number(e.target.value));
              if (Number.isFinite(n) && n >= 1 && n <= 99) {
                const next = { ...cfg, enabled: true, threshold: n };
                setCfg(next);
                writeLimitWarn(next);
              }
            }}
          />
          <small className="studio-hint">% left</small>
        </div>
      </div>
    </div>
  );
}
export function AccountLimits({
  studio,
  call,
  claude,
}: {
  studio: StudioSnapshot;
  call: StudioCall;
  claude?: WindowInfo;
}) {
  const [checks, set] = useState<Record<string, StoredLimit>>(readStoredLimits);
  const [loading, setLoading] = useState<Record<string, boolean>>({});
  const providers = studio.providers.filter((p) => p.available);
  const liveIds = providers
    .filter((p) => ["codex", "agy"].includes(p.id))
    .map((p) => p.id);

  async function check(provider: string) {
    setLoading((prev) => ({ ...prev, [provider]: true }));
    try {
      const data = await call<Group[]>("usage.limits", { provider });
      const next = writeStoredLimit(
        provider,
        data.length ? data : "No limits reported.",
      );
      set(next);
    } catch (e) {
      const entry: StoredLimit = { data: String(e), at: Date.now() };
      set((prev) => ({ ...prev, [provider]: entry }));
    } finally {
      setLoading((prev) => ({ ...prev, [provider]: false }));
    }
  }

  useEffect(() => {
    for (const id of liveIds) void check(id);
  }, [liveIds.join(",")]);

  if (!providers.length) return null;
  return (
    <div className="st-group">
      <div className="st-item">
        <div className="st-item-info">
          <strong>Account limits</strong>
          <small>
            Includes usage outside Tria. Loads automatically and stores the last
            check for each provider.
          </small>
        </div>
      </div>
      {providers.map((p) => {
        const live = ["codex", "agy"].includes(p.id);
        const percent = claude?.utilization;
        const claudePct =
          typeof percent === "number" && percent >= 0 && percent <= 1
            ? Math.round(100 * (1 - percent))
            : null;
        const claudeReset = claude?.resetsAt
          ? " · resets " +
            new Date(claude.resetsAt * 1000).toLocaleString("en", {
              month: "short",
              day: "numeric",
              hour: "2-digit",
              minute: "2-digit",
              hour12: false,
            })
          : "";
        const stored = checks[p.id];
        const data = stored?.data;
        const busy = !!loading[p.id];
        return (
          <div key={p.id} className="st-item stack">
            <div className="studio-row spread">
              <strong>{p.label}</strong>
              {live && (
                <button
                  className="studio-btn sm"
                  aria-label={"Check " + p.label + " limits"}
                  disabled={busy}
                  onClick={() => check(p.id)}
                >
                  {busy ? "Checking…" : data ? "Refresh" : "Check"}
                </button>
              )}
            </div>
            {!live &&
              (p.id === "claude" && claude && claudePct !== null ? (
                <div className="quota-window">
                  <div className="studio-row spread">
                    <small>
                      {claude.rateLimitType.replaceAll("_", " ")}
                      {claudeReset}
                    </small>
                    <strong>{claudePct}% left</strong>
                  </div>
                  <div className="us-bar-track">
                    <div
                      className="us-bar-fill"
                      style={{ width: claudePct + "%" }}
                    />
                  </div>
                </div>
              ) : (
                <small className="studio-hint">
                  {p.id === "claude"
                    ? claude
                      ? claude.rateLimitType.replaceAll("_", " ") +
                        " · " +
                        (claude.status || "Last reported") +
                        claudeReset
                      : "Claude Code doesn’t expose a headless quota command. Limits appear after a Claude turn, or run /usage inside Claude Code."
                    : p.id === "gemini"
                      ? "Run /stats in Gemini CLI."
                      : "Check your gateway dashboard."}
                </small>
              ))}
            {typeof data === "string" ? (
              <small>{data}</small>
            ) : (
              data?.map((group, i) => (
                <div key={i}>
                  {group.name !== p.label && <small>{group.name}</small>}
                  {group.rows.map((w, j) => (
                    <div key={j} className="quota-window">
                      <div className="studio-row spread">
                        <small>
                          {w.label}
                          {w.reset}
                        </small>
                        <strong>{w.pct}% left</strong>
                      </div>
                      <div className="us-bar-track">
                        <div
                          className="us-bar-fill"
                          style={{ width: w.pct + "%" }}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              ))
            )}
          </div>
        );
      })}
    </div>
  );
}
