import { useState, useEffect, useRef } from "react";
import { X, Check, FileText, AudioLines } from "lucide-react";
import type { StudioSnapshot, StudioCall } from "./studioTypes";
import type { State } from "./state";
import { RouteSelect } from "./RouteSelect";
import {
  ACCENT_SWATCHES,
  APP_VERSION,
  THEMES,
  readDesktopPrefs,
  saveDesktopPrefs,
  type DesktopPrefs,
} from "./desktopPrefs";
import { writeLimitWarn } from "./SettingsPanels";
import { Logo } from "./Logo";

const ONBOARDING_KEY = "tria.onboarding";
const ROLES = [
  {
    id: "vibecoder",
    label: "Starter / Vibecoder",
    effect: "Manual approvals · compact view · alerts at 15% quota",
    apply: () => {
      saveDesktopPrefs({ verboseActivity: false, localOnly: false });
      writeLimitWarn({ enabled: true, window: "daily", threshold: 15 });
    },
  },
  {
    id: "developer",
    label: "Developer",
    effect: "Compact view · alerts at 10% quota · remote & local APIs",
    apply: () => {
      saveDesktopPrefs({ verboseActivity: false, localOnly: false });
      writeLimitWarn({ enabled: true, window: "daily", threshold: 10 });
    },
  },
  {
    id: "researcher",
    label: "Researcher / Scientist",
    effect: "Verbose logs · local-only privacy on · alerts at 10%",
    apply: () => {
      saveDesktopPrefs({ verboseActivity: true, localOnly: true });
      writeLimitWarn({ enabled: true, window: "daily", threshold: 10 });
    },
  },
  {
    id: "other",
    label: "Other / Exploring",
    effect: "Balanced defaults · easy to change anytime in Settings",
    apply: () => {
      saveDesktopPrefs({ verboseActivity: false, localOnly: false });
      writeLimitWarn({ enabled: true, window: "daily", threshold: 10 });
    },
  },
] as const;

const API_PRESETS = [
  { id: "openrouter", label: "OpenRouter", baseUrl: "https://openrouter.ai/api/v1", auth: "api-key", keyEnv: "OPENROUTER_API_KEY" },
  { id: "openai", label: "OpenAI", baseUrl: "https://api.openai.com/v1", auth: "api-key", keyEnv: "OPENAI_API_KEY" },
  { id: "ollama", label: "Ollama (local)", baseUrl: "http://127.0.0.1:11434/v1", auth: "none", keyEnv: "" },
  { id: "lmstudio", label: "LM Studio (local)", baseUrl: "http://127.0.0.1:1234/v1", auth: "none", keyEnv: "" },
] as const;

const SOURCES = [
  "X / Twitter",
  "Reddit",
  "Hacker News",
  "YouTube",
  "Friend",
  "Search",
  "Other",
] as const;

export function Setup({
  studio,
  call,
  close,
}: {
  studio: StudioSnapshot;
  call: StudioCall;
  close: () => void;
}) {
  const box = useRef<HTMLDialogElement>(null);
  const [step, setStep] = useState<0 | 1 | 2 | 3>(0);
  const [prefs, setPrefs] = useState<DesktopPrefs>(readDesktopPrefs);
  const [role, setRole] = useState<(typeof ROLES)[number]["id"]>("developer");
  const [mode, setMode] = useState<"cli" | "api">("cli");
  const [apiPreset, setApiPreset] = useState<string>("openrouter");
  const [apiBase, setApiBase] = useState<string>(API_PRESETS[0].baseUrl);
  const [apiModel, setApiModel] = useState<string>("");
  const [apiKey, setApiKey] = useState<string>("");
  const [source, setSource] = useState<string>("");
  const [shareAnon, setShareAnon] = useState(false);
  const [route, choose] = useState({
    a: studio.settings.agent,
    model: studio.settings.model,
    effort: studio.settings.effort,
  });
  const [saving, wait] = useState(false),
    [error, warn] = useState("");
  useEffect(() => {
    const el = box.current!;
    el.showModal();
    return () => el.close();
  }, []);

  function updateAppearance(patch: Partial<DesktopPrefs>) {
    setPrefs(saveDesktopPrefs(patch));
  }

  async function saveAll() {
    wait(true);
    warn("");
    try {
      const selectedRole = ROLES.find((r) => r.id === role) || ROLES[1];
      selectedRole.apply();
      await call("privacy.localOnly", { enabled: role === "researcher" });
      if (mode === "cli" && route.a) {
        const patch: Record<string, string> = {
          agent: route.a,
          model: route.model,
          effort: route.effort,
        };
        if (role === "vibecoder") patch.mode = "manual";
        await call("settings.update", { patch });
      } else if (mode === "api") {
        const preset = API_PRESETS.find((p) => p.id === apiPreset) || API_PRESETS[0];
        await call("profiles.save", {
          name: preset.id,
          template: preset.id,
          baseUrl: apiBase.trim() || preset.baseUrl,
          model: apiModel.trim(),
          auth: preset.auth,
          keyEnv: preset.keyEnv,
          apiKey: apiKey.trim() || undefined,
          localOnly: role === "researcher",
        });
      }
      const record = {
        role,
        setupMode: mode,
        source,
        theme: prefs.theme,
        accent: prefs.accent,
        shareAnon,
        completedAt: new Date().toISOString(),
      };
      try {
        localStorage.setItem(ONBOARDING_KEY, JSON.stringify(record));
      } catch {}
      const endpoint = (import.meta.env.VITE_ONBOARDING_URL || "").trim();
      if (shareAnon && endpoint && role !== "researcher") {
        void fetch(endpoint, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            role,
            setupMode: mode,
            source,
            theme: prefs.theme,
            accent: prefs.accent,
            appVersion: APP_VERSION,
          }),
        }).catch(() => {});
      }
      close();
    } catch (e) {
      warn(String(e));
      wait(false);
    }
  }

  const cardStyle = (active: boolean) => ({
    padding: "10px 12px",
    borderRadius: 10,
    border: active ? `1px solid ${prefs.accent}` : "1px solid rgba(255,255,255,0.12)",
    background: active ? "rgba(255,255,255,0.08)" : "rgba(255,255,255,0.02)",
    cursor: "pointer",
    textAlign: "left" as const,
    display: "flex",
    flexDirection: "column" as const,
    gap: 3,
  });

  const canNextSetup =
    mode === "cli" ? Boolean(route.a) : Boolean(apiBase.trim());

  return (
    <dialog
      ref={box}
      className="default-setup"
      aria-labelledby="setup-heading"
      onCancel={(e) => {
        e.preventDefault();
        if (!saving) close();
      }}
    >
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 8 }}>
        <Logo width={32} alt="" />
        <small style={{ opacity: 0.55 }}>{step + 1} / 4</small>
      </div>

      {step === 0 && (
        <>
          <h2 id="setup-heading">Pick your look</h2>
          <p>Live-previewed right away. You can change it anytime in Appearance.</p>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 8, marginBottom: 14 }}>
            {THEMES.map((t) => (
              <button
                key={t.id}
                type="button"
                style={{
                  ...cardStyle(prefs.theme === t.id),
                  flexDirection: "row",
                  alignItems: "center",
                  gap: 8,
                }}
                onClick={() => updateAppearance({ theme: t.id })}
              >
                <span
                  style={{
                    width: 14,
                    height: 14,
                    borderRadius: 99,
                    background: t.bg,
                    border: "1px solid rgba(255,255,255,0.35)",
                    flex: "0 0 14px",
                  }}
                />
                <span style={{ fontSize: 13 }}>{t.label}</span>
              </button>
            ))}
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 6 }}>
            <small style={{ opacity: 0.7, marginRight: 4 }}>Accent</small>
            {ACCENT_SWATCHES.map((sw) => (
              <button
                key={sw.id}
                type="button"
                title={sw.label}
                aria-label={`Accent ${sw.label}`}
                onClick={() => updateAppearance({ accent: sw.id })}
                style={{
                  width: 24,
                  height: 24,
                  padding: 0,
                  flex: "0 0 24px",
                  borderRadius: 99,
                  background: sw.id,
                  border: prefs.accent === sw.id ? "2px solid #fff" : "2px solid transparent",
                  cursor: "pointer",
                }}
              />
            ))}
          </div>
          <footer>
            <button disabled={saving} onClick={close}>Skip for now</button>
            <i />
            <button className="primary" onClick={() => setStep(1)}>Next</button>
          </footer>
        </>
      )}

      {step === 1 && (
        <>
          <h2 id="setup-heading">What best describes you?</h2>
          <p>This actually tunes your starting safety, verbosity, and quota alerts.</p>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8, marginBottom: 8 }}>
            {ROLES.map((r) => (
              <button
                key={r.id}
                type="button"
                style={cardStyle(role === r.id)}
                onClick={() => setRole(r.id)}
              >
                <strong style={{ fontSize: 13 }}>{r.label}</strong>
                <small style={{ opacity: 0.65, lineHeight: 1.35 }}>{r.effect}</small>
              </button>
            ))}
          </div>
          <footer>
            <button disabled={saving} onClick={() => setStep(0)}>Back</button>
            <i />
            <button className="primary" onClick={() => setStep(2)}>Next</button>
          </footer>
        </>
      )}

      {step === 2 && (
        <>
          <h2 id="setup-heading">Choose your default setup</h2>
          <p>Pick one way to start — a local CLI subscription or an API / local model.</p>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8, marginBottom: 12 }}>
            <button type="button" style={cardStyle(mode === "cli")} onClick={() => setMode("cli")}>
              <strong style={{ fontSize: 13 }}>CLI harness</strong>
              <small style={{ opacity: 0.65 }}>Claude, Codex, Antigravity, Gemini</small>
            </button>
            <button type="button" style={cardStyle(mode === "api")} onClick={() => setMode("api")}>
              <strong style={{ fontSize: 13 }}>API / Local model</strong>
              <small style={{ opacity: 0.65 }}>OpenRouter, OpenAI, Ollama, LM Studio</small>
            </button>
          </div>
          {mode === "cli" ? (
            <>
              <div className="setup-labels">
                <span>Harness</span>
                <span>Model</span>
                <span>Effort</span>
              </div>
              <RouteSelect
                studio={studio}
                call={call}
                cli={route.a}
                model={route.model}
                effort={route.effort}
                onChange={choose}
                disabled={saving}
              />
            </>
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
              <select
                className="studio-select"
                aria-label="API provider"
                value={apiPreset}
                onChange={(e) => {
                  const p = API_PRESETS.find((x) => x.id === e.target.value) || API_PRESETS[0];
                  setApiPreset(p.id);
                  setApiBase(p.baseUrl);
                }}
              >
                {API_PRESETS.map((p) => (
                  <option key={p.id} value={p.id}>{p.label}</option>
                ))}
              </select>
              <input
                className="studio-input"
                aria-label="Base URL"
                placeholder="https://openrouter.ai/api/v1"
                value={apiBase}
                onChange={(e) => setApiBase(e.target.value)}
              />
              <input
                className="studio-input"
                aria-label="Model ID"
                placeholder="Default model ID (optional)"
                value={apiModel}
                onChange={(e) => setApiModel(e.target.value)}
              />
              {API_PRESETS.find((p) => p.id === apiPreset)?.auth !== "none" && (
                <input
                  className="studio-input"
                  type="password"
                  aria-label="API key"
                  placeholder="API key (stored in OS keychain)"
                  value={apiKey}
                  onChange={(e) => setApiKey(e.target.value)}
                />
              )}
            </div>
          )}
          {error && <p className="red">{error}</p>}
          <footer>
            <button disabled={saving} onClick={() => setStep(1)}>Back</button>
            <i />
            <button disabled={saving || !canNextSetup} className="primary" onClick={() => setStep(3)}>
              Next
            </button>
          </footer>
        </>
      )}

      {step === 3 && (
        <>
          <h2 id="setup-heading">One quick question</h2>
          <p>Optional — where did you hear about Tria?</p>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginBottom: 14 }}>
            {SOURCES.map((s) => (
              <button
                key={s}
                type="button"
                style={{
                  ...cardStyle(source === s),
                  padding: "6px 10px",
                  flexDirection: "row",
                }}
                onClick={() => setSource(source === s ? "" : s)}
              >
                {s}
              </button>
            ))}
          </div>
          <label
            style={{
              display: "flex",
              alignItems: "center",
              gap: 8,
              fontSize: 12,
              opacity: 0.85,
              marginBottom: 8,
              cursor: "pointer",
            }}
          >
            <input
              type="checkbox"
              checked={shareAnon}
              onChange={(e) => setShareAnon(e.target.checked)}
              style={{ width: "auto", margin: 0, flex: "0 0 auto" }}
            />
            <span>Share anonymous role &amp; referral answers (never code, paths, or keys)</span>
          </label>
          {error && <p className="red">{error}</p>}
          <footer>
            <button disabled={saving} onClick={() => setStep(2)}>Back</button>
            <i />
            <button disabled={saving || !canNextSetup} className="primary" onClick={saveAll}>
              Save defaults
            </button>
          </footer>
        </>
      )}
    </dialog>
  );
}

export function Attachment({
  name,
  item,
  call,
  remove,
}: {
  name: string;
  item?: { id: string; type: string };
  call: StudioCall;
  remove: () => void;
}) {
  const [url, show] = useState("");
  const preview = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (!item?.type.startsWith("image/")) return;
    let active = true;
    call<string>("attachments.preview", { key: item.id })
      .then((data) => {
        if (active) show(data);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [item?.id, call]);
  return (
    <div className="upload-chip">
      {url ? (
        <button
          aria-label={"Preview " + name}
          onClick={() => preview.current?.showModal()}
        >
          <img src={url} alt={name} />
        </button>
      ) : item?.type.startsWith("audio/") ? (
        <AudioLines />
      ) : (
        <FileText />
      )}
      <span title={name}>{name}</span>
      <button aria-label={"Remove " + name} onClick={remove}>
        <X />
      </button>
      {url && (
        <dialog
          className="image-viewer"
          ref={preview}
          aria-label={name}
          onClick={() => preview.current?.close()}
        >
          <img src={url} alt={name} />
          <button aria-label="Close preview">
            <X />
          </button>
        </dialog>
      )}
    </div>
  );
}

export function Recording({
  state,
  finish,
  cancel,
}: {
  state: State;
  finish: () => void;
  cancel: () => void;
}) {
  const [now, tick] = useState(Date.now);
  useEffect(() => {
    const id = setInterval(() => tick(Date.now()), 500);
    return () => clearInterval(id);
  }, []);
  const f = state.voiceFrame,
    seconds = Math.max(0, Math.floor((now - (f?.started || now)) / 1000));
  const levels = f?.levels || [];
  return (
    <div className="recording">
      <div className="record-head">
        <span className="rec-dot" />
        <strong role="status">{state.voiceStatus}</strong>
        <span>{f?.language}</span>
        <i />
        <time>
          {Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, "0")}
        </time>
      </div>
      <div className="record-wave" aria-hidden="true">
        {Array.from({ length: 34 }, (_, i) => (
          <span
            key={i}
            style={{
              height: 3 + Math.min(1, levels[i + levels.length - 34] || 0) * 31,
            }}
          />
        ))}
      </div>
      <div className="transcript" aria-live="polite">
        {f?.partial || "Your transcript will appear here."}
      </div>
      <footer>
        <button onClick={cancel}>
          <X />
          Cancel
        </button>
        <i />
        <button className="primary" onClick={finish}>
          <Check />
          Finish dictation
        </button>
      </footer>
    </div>
  );
}
