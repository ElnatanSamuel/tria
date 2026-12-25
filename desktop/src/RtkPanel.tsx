import { useCallback, useEffect, useRef, useState } from "react";
import type { StudioCall, StudioSnapshot } from "./studioTypes";

type Gain = {
  installed: boolean;
  connected?: string[];
  canInstall?: boolean;
  summary?: {
    total_commands: number;
    total_saved: number;
    total_input: number;
    total_output: number;
    avg_savings_pct: number;
  };
};
export function RtkPanel({
  call,
  studio,
  locked,
}: {
  call: StudioCall;
  studio: StudioSnapshot;
  locked: boolean;
}) {
  const options = studio.providers.filter(
    (p) => p.installed && p.id !== "free",
  );
  const [provider, choose] = useState(
    options.find((p) => p.id === studio.settings.agent)?.id ||
      options[0]?.id ||
      "",
  );
  const [data, show] = useState<Gain>();
  const [open, toggle] = useState(false);
  const [busy, setBusy] = useState(false);
  const [installing, setInstalling] = useState(false);
  const installingRef = useRef(false);
  const [message, notify] = useState("");
  const refresh = useCallback(async () => {
    setBusy(true);
    try {
      show(await call<Gain>("rtk.gain"));
    } catch {
      notify(
        "Couldn’t read savings. Check that RTK supports JSON reports, then refresh.",
      );
    } finally {
      setBusy(false);
    }
  }, [call]);
  useEffect(() => {
    void refresh();
  }, [refresh]);
  useEffect(() => () => {
    if (installingRef.current) void call("rtk.cancel").catch(() => {});
  }, [call]);
  const selected = options.find((p) => p.id === provider);
  const connected = data?.connected?.includes(provider);
  const configured = options.filter((p) => data?.connected?.includes(p.id));
  const changes: Record<string, string> = {
    codex:
      "Adds instructions to AGENTS.md and RTK.md and registers a command hook in hooks.json.",
    claude:
      "Adds instructions to CLAUDE.md and RTK.md and registers a Bash hook in settings.json.",
    agy: "Installs the RTK plugin with command hooks and instructions in Antigravity’s plugin folder.",
    gemini:
      "Adds instructions to GEMINI.md and registers a command hook in settings.json.",
  };
  async function configure() {
    setBusy(true);
    const willInstall = !data?.installed;
    installingRef.current = willInstall;
    setInstalling(willInstall);
    notify("");
    try {
      const result = await call<{ configured: boolean }>("rtk.configure", {
        provider,
        confirm: true,
        install: willInstall,
      });
      toggle(false);
      notify(
        result.configured
          ? `RTK is configured for ${selected?.label}. Tria starts a new provider process for each request. If you also have ${selected?.label} running in a terminal, reopen that session to load the changes.`
          : `RTK finished setup but Tria couldn’t verify the ${selected?.label} hook. Check the provider’s settings before trying again.`,
      );
      await refresh();
    } catch (e) {
      notify(String(e).slice(0, 320));
    } finally {
      installingRef.current = false;
      setInstalling(false);
      setBusy(false);
    }
  }
  async function cancelInstall() {
    await call("rtk.cancel").catch(() => {});
    notify("RTK installation cancelled.");
  }
  const stats = data?.summary;
  const percent = Math.max(0, Math.min(100, stats?.avg_savings_pct || 0));
  return (
    <div className="st-group">
      <div className="st-item">
        <div className="st-item-info">
          <strong>RTK · Command output compression</strong>
          <small>
            RTK shortens output from supported commands, such as test runs and
            Git diffs, before it reaches the model. This can reduce input
            tokens.
          </small>
          {data?.installed && (
            <small>
              {configured.length
                ? "Configured for " + configured.map((p) => p.label).join(", ")
                : "Installed · No supported hooks detected"}
            </small>
          )}
        </div>
        <button
          className="studio-btn sm"
          disabled={busy}
          onClick={() => {
            notify("");
            void refresh();
          }}
        >
          Refresh
        </button>
        {data && (
          <button
            className="studio-btn sm"
            disabled={busy}
            onClick={() => toggle(!open)}
          >
            {open
              ? "Close"
              : configured.length
                ? "Manage RTK"
                : "Configure RTK"}
          </button>
        )}
      </div>
      {data?.installed && !stats && (
        <small className="st-item">
          Savings report unavailable. Refresh to retry.
        </small>
      )}
      {stats && (
        <div className="st-item stack">
          <div className="studio-row spread">
            <strong>{stats.total_saved.toLocaleString()} tokens saved</strong>
            <span className="green">{percent.toFixed(1)}% saved</span>
          </div>
          <div className="us-bar-track">
            <div className="us-bar-fill" style={{ width: percent + "%" }} />
          </div>
          <small className="studio-hint">
            All providers on this computer ·{" "}
            {stats.total_commands.toLocaleString()} commands ·{" "}
            {stats.total_input.toLocaleString()} input ·{" "}
            {stats.total_output.toLocaleString()} output
          </small>
        </div>
      )}
      {open && data && (
        <div className="st-item stack">
          {!data.installed && !data.canInstall ? (
            <p>
              Install RTK from the rtk-ai/rtk releases, then refresh to set up
              CLI hooks.
            </p>
          ) : !options.length ? (
            <p>Install a coding CLI first.</p>
          ) : (
            <>
              <strong>Choose a provider</strong>
              <div className="studio-row">
                <select
                  className="studio-select"
                  aria-label="RTK provider"
                  value={provider}
                  disabled={busy}
                  onChange={(e) => choose(e.target.value)}
                >
                  {options.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.label}
                      {data.connected?.includes(p.id) ? " · Configured" : ""}
                    </option>
                  ))}
                </select>
              </div>
              <small className="studio-hint">
                {connected ? (
                  `RTK is already configured for ${selected?.label} across projects.`
                ) : (
                  <>
                    {!data.installed && "Installs RTK with Homebrew. "}Changes{" "}
                    {selected?.label} settings across all projects, including
                    when you use it outside Tria. {changes[provider]}{" "}
                    {studio.settings.mode === "plan" &&
                      "Leave Plan mode to configure."}
                  </>
                )}
              </small>
              <div className="studio-row">
                {installing && (
                  <button
                    className="studio-btn sm"
                    onClick={() => void cancelInstall()}
                  >
                    Cancel install
                  </button>
                )}
                {!connected && (
                  <button
                    className="studio-btn primary sm"
                    disabled={
                      locked ||
                      busy ||
                      !provider ||
                      studio.settings.mode === "plan"
                    }
                    onClick={configure}
                  >
                    {busy
                      ? "Working…"
                      : (data.installed
                          ? "Enable for "
                          : "Install and enable for ") + selected?.label}
                  </button>
                )}
              </div>
            </>
          )}
        </div>
      )}
      {message && (
        <div className="st-item" role="status">
          {message}
        </div>
      )}
    </div>
  );
}
