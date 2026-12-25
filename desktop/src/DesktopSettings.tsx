import { useState } from "react";
import {
  ACCENT_SWATCHES,
  APP_VERSION,
  THEMES,
  readDesktopPrefs,
  saveDesktopPrefs,
  type DesktopPrefs,
} from "./desktopPrefs";

export function AppearanceSettings({
  flash,
}: {
  flash: (text: string, err?: boolean) => void;
}) {
  const [prefs, setPrefs] = useState<DesktopPrefs>(readDesktopPrefs);

  const update = (patch: Partial<DesktopPrefs>, message?: string) => {
    const next = saveDesktopPrefs(patch);
    setPrefs(next);
    if (message) flash(message);
  };

  return (
    <div className="st-section">
      <div className="st-group">
        <div className="st-item">
          <div className="st-item-info">
            <strong>Theme</strong>
            <small>Desktop appearance only. Does not affect the CLI.</small>
          </div>
          <select
            className="studio-select"
            aria-label="Theme"
            value={prefs.theme}
            onChange={(e) => {
              const theme = e.target.value as DesktopPrefs["theme"];
              const label = THEMES.find((t) => t.id === theme)?.label || theme;
              update({ theme }, `Theme: ${label}`);
            }}
          >
            {THEMES.map((t) => (
              <option key={t.id} value={t.id}>
                {t.label}
              </option>
            ))}
          </select>
        </div>

        <div className="st-item">
          <div className="st-item-info">
            <strong>Accent color</strong>
            <small>Highlights buttons, focus rings, and active indicators.</small>
          </div>
          <select
            className="studio-select"
            aria-label="Accent color"
            value={prefs.accent}
            onChange={(e) => {
              const accent = e.target.value;
              const label =
                ACCENT_SWATCHES.find((sw) => sw.id === accent)?.label || accent;
              update({ accent }, `Accent: ${label}`);
            }}
          >
            {ACCENT_SWATCHES.map((sw) => (
              <option key={sw.id} value={sw.id}>
                {sw.label}
              </option>
            ))}
          </select>
        </div>

        <div className="st-item">
          <div className="st-item-info">
            <strong>Text size</strong>
            <small>Scales text across the app and chats.</small>
          </div>
          <div className="st-range-wrap">
            <input
              type="range"
              className="st-range"
              aria-label="Text size"
              min={12}
              max={18}
              step={1}
              value={prefs.fontSize}
              onChange={(e) => {
                const fontSize = Number(e.target.value);
                update({ fontSize });
              }}
            />
            <span className="studio-pill">{prefs.fontSize}px</span>
          </div>
        </div>
      </div>
    </div>
  );
}

export function GeneralDesktopSettings({
  flash,
}: {
  flash: (text: string, err?: boolean) => void;
}) {
  const [prefs, setPrefs] = useState<DesktopPrefs>(readDesktopPrefs);

  const update = (patch: Partial<DesktopPrefs>, message?: string) => {
    const next = saveDesktopPrefs(patch);
    setPrefs(next);
    if (message) flash(message);
  };

  const toggleNotifications = async () => {
    if (prefs.notifications) {
      update({ notifications: false }, "Notifications off");
      return;
    }
    if (typeof Notification === "undefined") {
      flash("Notifications are not supported here.", true);
      return;
    }
    const perm =
      Notification.permission === "granted"
        ? "granted"
        : await Notification.requestPermission();
    if (perm === "granted") {
      update({ notifications: true }, "Notifications enabled");
    } else {
      flash("Allow notifications in System Settings.", true);
    }
  };

  return (
    <>
      <div className="st-group">
        <div className="st-item">
          <div className="st-item-info">
            <strong>Verbose tool activity</strong>
            <small>Expand file reads, edits, and command steps by default for all agents.</small>
          </div>
          <select
            className="studio-select"
            aria-label="Verbose tool activity"
            value={prefs.verboseActivity ? "on" : "off"}
            onChange={(e) => {
              const verboseActivity = e.target.value === "on";
              update(
                { verboseActivity },
                verboseActivity ? "Verbose activity" : "Compact activity",
              );
            }}
          >
            <option value="off">Compact</option>
            <option value="on">Verbose</option>
          </select>
        </div>

        <div className="st-item">
          <div className="st-item-info">
            <strong>Desktop notifications</strong>
            <small>Notify when a task finishes while Tria is in the background.</small>
          </div>
          <button
            type="button"
            className={`studio-btn sm ${prefs.notifications ? "primary" : ""}`}
            aria-label="Desktop notifications"
            aria-pressed={prefs.notifications}
            onClick={() => void toggleNotifications()}
          >
            {prefs.notifications ? "On" : "Off"}
          </button>
        </div>

        <div className="st-item">
          <div className="st-item-info">
            <strong>Local-only privacy mode</strong>
            <small>Restrict API profiles to localhost endpoints (Ollama, LM Studio, vLLM) for sensitive or unpublished data.</small>
          </div>
          <button
            type="button"
            className={`studio-btn sm ${prefs.localOnly ? "primary" : ""}`}
            aria-label="Local-only privacy mode"
            aria-pressed={prefs.localOnly}
            onClick={() =>
              update(
                { localOnly: !prefs.localOnly },
                !prefs.localOnly ? "Local-only mode enabled" : "Local-only mode off",
              )
            }
          >
            {prefs.localOnly ? "On" : "Off"}
          </button>
        </div>
      </div>

      <div className="st-group">
        <div className="st-item">
          <div className="st-item-info">
            <strong>Tria Desktop</strong>
            <small>Version</small>
          </div>
          <span className="studio-pill">{APP_VERSION}</span>
        </div>
      </div>
    </>
  );
}

export function ShortcutsSettings({
  mod,
  flash,
}: {
  mod: string;
  flash: (text: string, err?: boolean) => void;
}) {
  const [prefs, setPrefs] = useState<DesktopPrefs>(readDesktopPrefs);

  const update = (patch: Partial<DesktopPrefs>, message?: string) => {
    const next = saveDesktopPrefs(patch);
    setPrefs(next);
    if (message) flash(message);
  };

  return (
    <div className="st-section">
      <div className="st-group">
        <div className="st-item">
          <div className="st-item-info">
            <strong>Send message</strong>
            <small>
              {prefs.sendOnEnter
                ? "Enter sends · Shift+Enter adds a new line."
                : `${mod}Enter sends · Enter adds a new line.`}
            </small>
          </div>
          <select
            className="studio-select"
            aria-label="Send message shortcut"
            value={prefs.sendOnEnter ? "enter" : "mod-enter"}
            onChange={(e) => {
              const sendOnEnter = e.target.value === "enter";
              update(
                { sendOnEnter },
                sendOnEnter ? "Enter sends" : `${mod}Enter sends`,
              );
            }}
          >
            <option value="enter">Enter</option>
            <option value="mod-enter">{mod}Enter</option>
          </select>
        </div>
      </div>

      <div className="st-group">
        <div className="st-item stack">
          <div className="st-item-info">
            <strong>Keyboard shortcuts</strong>
            <small>Active shortcuts in Tria Desktop.</small>
          </div>
          <div className="st-shortcuts">
            <kbd>{mod}N</kbd>
            <span>New chat</span>
            <kbd>{mod}O</kbd>
            <span>Open project folder</span>
            <kbd>{mod}K</kbd>
            <span>Search / resume chat</span>
            <kbd>{mod},</kbd>
            <span>Open settings</span>
            <kbd>{mod}R</kbd>
            <span>Start or stop dictation</span>
            <kbd>{prefs.sendOnEnter ? "Enter" : `${mod}Enter`}</kbd>
            <span>Send message</span>
            <kbd>{prefs.sendOnEnter ? "Shift+Enter" : "Enter"}</kbd>
            <span>New line in composer</span>
            <kbd>Shift+↑ / ↓</kbd>
            <span>Recall older or newer prompts in this chat</span>
            <kbd>Shift+Tab</kbd>
            <span>Cycle permission mode</span>
            <kbd>Esc</kbd>
            <span>Close dialog or stop running turn</span>
          </div>
        </div>
      </div>
    </div>
  );
}
