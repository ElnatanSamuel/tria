export type DesktopPrefs = {
  theme: "dark" | "oled" | "slate" | "midnight" | "forest" | "warm";
  accent: string;
  fontSize: number;
  verboseActivity: boolean;
  notifications: boolean;
  sendOnEnter: boolean;
  localOnly: boolean;
};

export const APP_VERSION = "0.1 beta";
const PREFS_KEY = "tria.desktopPrefs";

export const DEFAULT_PREFS: DesktopPrefs = {
  theme: "dark",
  accent: "#85e6a6",
  fontSize: 15,
  verboseActivity: false,
  notifications: false,
  sendOnEnter: true,
  localOnly: false,
};

export const ACCENT_SWATCHES = [
  { id: "#85e6a6", label: "Mint" },
  { id: "#2dd4bf", label: "Teal" },
  { id: "#7cb7ff", label: "Blue" },
  { id: "#b89cff", label: "Violet" },
  { id: "#f5b96b", label: "Amber" },
  { id: "#ff8b8b", label: "Coral" },
];

export const THEMES: { id: DesktopPrefs["theme"]; label: string; bg: string; nav: string }[] = [
  { id: "dark", label: "Dark", bg: "#1b1b1d", nav: "#151517" },
  { id: "oled", label: "OLED", bg: "#09090b", nav: "#050506" },
  { id: "slate", label: "Slate", bg: "#141820", nav: "#0f131a" },
  { id: "midnight", label: "Midnight", bg: "#101218", nav: "#0b0d12" },
  { id: "forest", label: "Forest", bg: "#111916", nav: "#0b120f" },
  { id: "warm", label: "Warm", bg: "#1b1815", nav: "#14110f" },
];

const VALID_THEMES = new Set(THEMES.map((t) => t.id));

export function readDesktopPrefs(): DesktopPrefs {
  try {
    const raw = JSON.parse(localStorage.getItem(PREFS_KEY) || "{}");
    const size = Number(raw.fontSize);
    return {
      theme: VALID_THEMES.has(raw.theme) ? raw.theme : "dark",
      accent: typeof raw.accent === "string" && /^#[0-9a-f]{6}$/i.test(raw.accent)
        ? raw.accent
        : DEFAULT_PREFS.accent,
      fontSize: Number.isFinite(size) && size >= 12 && size <= 18 ? Math.round(size) : 15,
      verboseActivity: Boolean(raw.verboseActivity),
      notifications: Boolean(raw.notifications),
      sendOnEnter: raw.sendOnEnter !== false,
      localOnly: Boolean(raw.localOnly),
    };
  } catch {
    return { ...DEFAULT_PREFS };
  }
}

export function applyDesktopPrefs(prefs: DesktopPrefs) {
  const root = document.documentElement;
  const theme = THEMES.find((t) => t.id === prefs.theme) || THEMES[0];
  root.dataset.theme = theme.id;
  root.style.setProperty("--accent", prefs.accent);
  root.style.setProperty("--bg-main", theme.bg);
  root.style.setProperty("--bg-nav", theme.nav);
  root.style.setProperty("--chat-size", `${prefs.fontSize}px`);
  root.style.fontSize = `${Math.max(11, prefs.fontSize - 2)}px`;
}

export function saveDesktopPrefs(patch: Partial<DesktopPrefs>): DesktopPrefs {
  const next = { ...readDesktopPrefs(), ...patch };
  try {
    localStorage.setItem(PREFS_KEY, JSON.stringify(next));
  } catch {}
  applyDesktopPrefs(next);
  window.dispatchEvent(new Event("tria:prefs"));
  return next;
}

export function notifyDone(title: string, body: string) {
  const prefs = readDesktopPrefs();
  if (!prefs.notifications || document.hasFocus()) return;
  if (typeof Notification === "undefined") return;
  if (Notification.permission === "granted") {
    try {
      new Notification(title, { body });
    } catch {}
  }
}
