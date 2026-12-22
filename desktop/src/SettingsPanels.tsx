import { useState } from "react";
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
export function AccountLimits({
  studio,
  call,
  claude,
}: {
  studio: StudioSnapshot;
  call: StudioCall;
  claude?: WindowInfo;
}) {
  const [checks, set] = useState<Record<string, Group[] | string>>({});
  async function check(provider: string) {
    set((prev) => ({ ...prev, [provider]: "Checking…" }));
    try {
      const data = await call<Group[]>("usage.limits", { provider });
      set((prev) => ({
        ...prev,
        [provider]: data.length ? data : "No limits reported.",
      }));
    } catch (e) {
      set((prev) => ({ ...prev, [provider]: String(e) }));
    }
  }
  const providers = studio.providers.filter((p) => p.available);
  if (!providers.length) return null;
  return (
    <div className="st-group">
      <div className="st-item">
        <div className="st-item-info">
          <strong>Account limits</strong>
          <small>
            Includes usage outside Tria. Check runs the selected provider’s CLI
            in the background.
          </small>
        </div>
      </div>
      {providers.map((p) => {
        const live = ["codex", "agy"].includes(p.id);
        const percent = claude?.utilization;
        const claudeStatus = claude
          ? claude.rateLimitType.replaceAll("_", " ") +
            " · " +
            (typeof percent === "number" && percent >= 0 && percent <= 1
              ? Math.round(100 * (1 - percent)) + "% left"
              : claude.status || "Last reported") +
            " · resets " +
            new Date(claude.resetsAt * 1000).toLocaleString()
          : "No recent limit reported. Run /usage inside Claude Code to check your subscription.";
        const data = checks[p.id];
        return (
          <div key={p.id} className="st-item stack">
            <div className="studio-row spread">
              <strong>{p.label}</strong>
              {live && (
                <button
                  className="studio-btn sm"
                  aria-label={"Check " + p.label + " limits"}
                  disabled={data === "Checking…"}
                  onClick={() => check(p.id)}
                >
                  {data ? "Refresh" : "Check"}
                </button>
              )}
            </div>
            {!live && (
              <small className="studio-hint">
                {p.id === "claude"
                  ? claudeStatus
                  : p.id === "gemini"
                    ? "Run /stats in Gemini CLI."
                    : "Check your gateway dashboard."}
              </small>
            )}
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
