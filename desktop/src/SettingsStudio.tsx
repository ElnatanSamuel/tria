import {
  ApprovalForm,
  Pins,
  IgnoreEditor,
  AccountLimits,
  LimitWarningSetting,
  ApiProfilesCard,
} from "./SettingsPanels";
import { RtkPanel } from "./RtkPanel";
import {
  AppearanceSettings,
  GeneralDesktopSettings,
  ShortcutsSettings,
} from "./DesktopSettings";
import { useEffect, useState } from "react";
import {
  Settings,
  Sliders,
  Sparkles,
  Shield,
  Workflow,
  Cpu,
  Plug,
  Mic,
  Gauge,
  Wrench,
  X,
  Search,
  FileText,
  Notebook,
  FolderOpen,
  Trash2,
} from "lucide-react";
import type { StudioCall, StudioSnapshot } from "./studioTypes";
import { ProviderAccounts, type useProviderAccounts } from "./ProviderAccounts";
import { RouteSelect } from "./RouteSelect";

type Section =
  | "general"
  | "appearance"
  | "shortcuts"
  | "permissions"
  | "models"
  | "providers"
  | "rules"
  | "context"
  | "mcp"
  | "voice"
  | "usage"
  | "tools";

const navItems: {
  id: Section;
  group: string;
  label: string;
  icon: typeof Settings;
  keywords: string;
}[] = [
  {
    id: "general",
    group: "Workspace",
    label: "General",
    icon: Sliders,
    keywords: "cli model effort editor verbose notifications local-only privacy version beta",
  },
  {
    id: "appearance",
    group: "Workspace",
    label: "Appearance",
    icon: Sparkles,
    keywords: "theme dark oled slate accent color font size",
  },
  {
    id: "shortcuts",
    group: "Workspace",
    label: "Keyboard shortcuts",
    icon: Settings,
    keywords: "keyboard shortcuts keys enter send hotkeys",
  },
  {
    id: "permissions",
    group: "Workspace",
    label: "Permissions",
    icon: Shield,
    keywords: "saved approvals session revoke safety",
  },
  {
    id: "models",
    group: "Intelligence",
    label: "Workflow defaults",
    icon: Workflow,
    keywords: "models plan code review roles effort",
  },
  {
    id: "providers",
    group: "Intelligence",
    label: "Providers & Auth",
    icon: Cpu,
    keywords: "codex claude agy gemini gateway login",
  },
  {
    id: "context",
    group: "Context",
    label: "Chat context",
    icon: Notebook,
    keywords:
      "pinned notes antigravity defaults agy lean minimal prompt improvement rewrite preview",
  },
  {
    id: "rules",
    group: "Context",
    label: "Project rules",
    icon: FileText,
    keywords: "tria.md agents.md ignore instructions",
  },
  {
    id: "mcp",
    group: "Context",
    label: "MCP servers",
    icon: Plug,
    keywords: "connections server tools",
  },
  {
    id: "voice",
    group: "Context",
    label: "Voice & Fonts",
    icon: Mic,
    keywords: "audio dictation transcribe ethiopic amharic font",
  },
  {
    id: "usage",
    group: "System",
    label: "Usage & Budget",
    icon: Gauge,
    keywords: "tokens quota limits budget warning",
  },
  {
    id: "tools",
    group: "System",
    label: "Tools & Diagnostics",
    icon: Wrench,
    keywords: "doctor rtk",
  },
];

const roleLabels: {
  id: "plan" | "code" | "review" | "improve";
  label: string;
  desc: string;
}[] = [
  {
    id: "plan",
    label: "Plan",
    desc: "Inspects the project and proposes an approach.",
  },
  {
    id: "code",
    label: "Code",
    desc: "Implements the approved plan.",
  },
  {
    id: "review",
    label: "Review",
    desc: "Checks the changes for bugs and missing tests.",
  },
  {
    id: "improve",
    label: "Rewrite model",
    desc: "Choose which model rewrites your request.",
  },
];

type UsageData = {
  savings?: { count: number; baseline: number; sent: number; saved: number; percent: number };
  claudeWindow?: {
    rateLimitType: string;
    resetsAt: number;
    utilization?: number;
    status?: string;
  };
  providers: {
    a: string;
    count: number;
    seven: number;
    missing: number;
    input?: number;
    output?: number;
    cache?: number;
  }[];
  summary: { today: number; seven: number; missing: number };
  session: {
    input?: number;
    output?: number;
    cache?: number;
    total?: number;
    spent: number;
    turnsCount: number;
  };
  budget: number;
  turns: {
    a: string;
    model: string;
    role: string;
    at: number;
    tokens: { input?: number; output?: number; cache?: number; total?: number };
  }[];
};

const fmtNum = (n?: number) => (n === undefined ? "—" : n.toLocaleString("en"));
const compactNum = (n: number) =>
  new Intl.NumberFormat("en", {
    notation: "compact",
    maximumFractionDigits: 1,
  }).format(n);

export function SettingsStudio({
  accounts,
  studio,
  call,
  close,
  revealLocal,
  changeFolder,
  initialSection = "general",
  mod,
  locked,
}: {
  accounts: ReturnType<typeof useProviderAccounts>;
  studio: StudioSnapshot;
  call: StudioCall;
  close: () => void;
  revealLocal: () => void;
  changeFolder: () => void;
  initialSection?: Section;
  mod: string;
  locked: boolean;
}) {
  const [section, setSection] = useState<Section>(initialSection);
  const [query, setQuery] = useState("");
  const [toast, setToast] = useState<{ text: string; err?: boolean } | null>(
    null,
  );
  const [confirmFonts, setConfirmFonts] = useState(false);
  const [provider, setProvider] = useState(
    ["free","api"].includes(studio.settings.agent) ? "claude" : studio.settings.agent,
  );
  useEffect(() => {
    const installed = studio.providers.filter(
      (p) => p.installed && !["free","api"].includes(p.id),
    );
    if (!installed.some((p) => p.id === provider)) {
      const next =
        studio.settings.agent && !["free","api"].includes(studio.settings.agent)
          ? studio.settings.agent
          : installed[0]?.id || "claude";
      setProvider(next);
    }
  }, [studio.settings.agent, studio.providers]);
  const [removing, setRemoving] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);

  // In-modal Rule editor state
  const [editingRule, setEditingRule] = useState<{
    name: string;
    content: string;
    original: string | null;
  } | null>(null);
  // In-modal MCP state
  const [mcpOutput, setMcpOutput] = useState("");
  const [mcpBusy, setMcpBusy] = useState(false);
  const [mcpName, setMcpName] = useState("");
  const [mcpUrl, setMcpUrl] = useState("");
  // In-modal Usage & Diagnostics output
  const [usageData, setUsageData] = useState<UsageData | null>(null);
  const [diagOut, setDiagOut] = useState("");
  const [diagBusy, setDiagBusy] = useState(false);

  useEffect(() => {
    setSection(initialSection);
  }, [initialSection]);

  useEffect(() => {
    if (section !== "usage") return;
    let alive = true;
    call<UsageData>("usage.data")
      .then((res) => {
        if (alive) setUsageData(res);
      })
      .catch(() => {
        if (alive) flash("Could not read local usage.", true);
      });
    return () => {
      alive = false;
    };
  }, [section, studio.settings.tokenBudget]);

  const approvals = studio.settings.approvals || [];
  const grants = [
    ...studio.settings.sessionApprovals.map((key) => ({
      key,
      scope: "session",
    })),
    ...approvals.map((key) => ({ key, scope: "always" })),
  ];
  async function revoke(scope?: string, key?: string) {
    try {
      await call(scope ? "approvals.revoke" : "approvals.clear", {
        scope,
        key,
      });
      setConfirmClear(false);
      flash("Approvals updated");
    } catch (e) {
      flash(String(e), true);
    }
  }
  async function installFont() {
    try {
      const updated = await call<boolean>("fonts.install", { confirm: true });
      flash(updated ? "Font installed and VS Code updated" : "Font installed");
    } catch (e) {
      flash(String(e), true);
    } finally {
      setConfirmFonts(false);
    }
  }
  const flash = (text: string, err = false) => setToast({ text, err });

  async function update(
    patch: Record<string, unknown>,
    extra?: Record<string, unknown>,
  ) {
    try {
      await call("settings.update", { patch, ...extra });
      flash("Settings saved");
    } catch (e) {
      flash(e instanceof Error ? e.message : String(e), true);
    }
  }

  async function openRule(ruleName: string) {
    try {
      const res = await call<{
        name: string;
        content: string;
        exists: boolean;
      }>("rule.read", { name: ruleName });
      setEditingRule({
        name: res.name,
        content: res.content,
        original: res.exists ? res.content : null,
      });
    } catch (e) {
      flash(e instanceof Error ? e.message : String(e), true);
    }
  }

  async function saveRule() {
    if (!editingRule) return;
    try {
      await call("rule.write", editingRule);
      flash(`Saved ${editingRule.name}`);
      setEditingRule(null);
    } catch (e) {
      flash(e instanceof Error ? e.message : String(e), true);
    }
  }

  async function runMcp(action: string, payload: Record<string, unknown> = {}) {
    setMcpBusy(true);
    setRemoving(false);
    try {
      const res = await call<{ output: string }>(action, {
        ...payload,
        provider,
      });
      setMcpOutput(res.output || "Done");
    } catch (e) {
      setMcpOutput(e instanceof Error ? e.message : String(e));
    } finally {
      setMcpBusy(false);
    }
  }

  async function runDiag(action: "doctor.run") {
    setDiagBusy(true);
    try {
      const res = await call<{ output: string }>(action);
      setDiagOut(res.output || "Done");
    } catch (e) {
      setDiagOut(e instanceof Error ? e.message : String(e));
    } finally {
      setDiagBusy(false);
    }
  }

  const filtered = navItems.filter(
    (item) =>
      !query.trim() ||
      (item.label + " " + item.keywords)
        .toLowerCase()
        .includes(query.trim().toLowerCase()),
  );
  const groups = [...new Set(filtered.map((x) => x.group))];

  return (
    <div className="studio-backdrop" onClick={close}>
      <div
        className="studio-modal"
        role="dialog"
        aria-modal="true"
        aria-label="Settings"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="studio-header">
          <h2>
            <Settings />
            Settings
          </h2>
          <span className="studio-sub">
            {studio.settings.agent || "No CLI"} · {studio.settings.mode}
          </span>
          <i />
          {toast && (
            <span className={`studio-toast ${toast.err ? "err" : ""}`}>
              {toast.text}
            </span>
          )}
          <button
            className="studio-btn ghost icon"
            aria-label="Close"
            onClick={close}
          >
            <X />
          </button>
        </div>

        <div className="studio-body">
          <div className="studio-rail narrow">
            <div className="studio-rail-top">
              <div
                className="studio-row"
                style={{
                  gap: 6,
                  background: "#141416",
                  border: "1px solid #303034",
                  borderRadius: 8,
                  padding: "0 8px",
                }}
              >
                <Search style={{ width: 14, height: 14, color: "#7f7f87" }} />
                <input
                  style={{
                    flex: 1,
                    padding: "7px 0",
                    fontSize: 12.5,
                    outline: "none",
                  }}
                  placeholder="Search settings…"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                />
              </div>
            </div>
            <div className="studio-rail-scroll">
              {groups.map((g) => (
                <div key={g}>
                  <div className="studio-section-label">{g}</div>
                  {filtered
                    .filter((item) => item.group === g)
                    .map((item) => {
                      const Icon = item.icon;
                      return (
                        <button
                          key={item.id}
                          className={`studio-rail-item row ${section === item.id ? "active" : ""}`}
                          onClick={() => {
                            setSection(item.id);
                            setToast(null);
                          }}
                        >
                          <Icon style={{ width: 15, height: 15 }} />
                          <span>{item.label}</span>
                        </button>
                      );
                    })}
                </div>
              ))}
            </div>
          </div>

          <div
            key={section}
            className="studio-pane settings-scroll"
            tabIndex={0}
          >
            {section === "general" && (
              <>
                <div className="studio-pane-head">
                  <div>
                    <h3>General</h3>
                    <p>
                      Default coding CLI, model, external editor, and keyboard
                      shortcuts.
                    </p>
                  </div>
                </div>

                <div className="st-group">
                  <div className="st-item stack">
                    <div className="st-item-info">
                      <strong>Active CLI, model & reasoning effort</strong>
                      <small>
                        Applies to new turns in this project and updates your
                        default selection.
                      </small>
                    </div>
                    <RouteSelect
                      studio={studio}
                      call={call}
                      cli={studio.settings.agent}
                      model={studio.settings.model}
                      effort={studio.settings.effort}
                      disabled={locked || !studio.available.length}
                      onChange={(next) => {
                        if (next.a !== studio.settings.agent) {
                          void update({
                            agent: next.a,
                            model: next.model,
                            effort: next.effort,
                            modelAgent: next.a,
                          });
                        } else if (next.model !== studio.settings.model) {
                          void update({
                            model: next.model,
                            effort: next.effort,
                            modelAgent: next.a,
                          });
                        } else {
                          void update({
                            effort: next.effort,
                            effortAgent: next.a,
                          });
                        }
                      }}
                    />
                  </div>

                  <div className="st-item">
                    <div className="st-item-info">
                      <strong>Economy mode (token saver)</strong>
                      <small>
                        Compresses prompts locally, tightens history/handoff
                        budgets, and strips filler to cut token cost.
                      </small>
                    </div>
                    <button
                      type="button"
                      className={`studio-btn sm ${studio.settings.economyMode ? "primary" : ""}`}
                      aria-label="Economy mode"
                      aria-pressed={studio.settings.economyMode}
                      onClick={() =>
                        void update(
                          { economyMode: !studio.settings.economyMode },
                          studio.settings.economyMode
                            ? "Economy mode off"
                            : "Economy mode on · saving tokens",
                        )
                      }
                    >
                      {studio.settings.economyMode ? "On" : "Off"}
                    </button>
                  </div>

                  <div className="st-item">
                    <div className="st-item-info">
                      <strong>Pipeline suggestions</strong>
                      <small>
                        Offer a 1-click multi-agent pipeline (Plan → Code → UI
                        Polish → Audit) when a prompt looks like a full app or
                        multi-file feature.
                      </small>
                    </div>
                    <button
                      type="button"
                      className={`studio-btn sm ${studio.settings.pipelineSuggestions ? "primary" : ""}`}
                      aria-label="Pipeline suggestions"
                      aria-pressed={studio.settings.pipelineSuggestions}
                      onClick={() =>
                        void update(
                          { pipelineSuggestions: !studio.settings.pipelineSuggestions },
                          studio.settings.pipelineSuggestions
                            ? "Pipeline suggestions off"
                            : "Pipeline suggestions on",
                        )
                      }
                    >
                      {studio.settings.pipelineSuggestions ? "On" : "Off"}
                    </button>
                  </div>

                  <div className="st-item">
                    <div className="st-item-info">
                      <strong>Open files in editor</strong>
                      <small>
                        App launched when clicking file links in replies or
                        diffs. “auto” picks VS Code if installed or your OS
                        default.
                      </small>
                    </div>
                    <select
                      className="studio-select"
                      aria-label="Open files in editor"
                      value={studio.settings.editor}
                      onChange={(e) => void update({ editor: e.target.value })}
                    >
                      {(() => {
                        const options = studio.settings.installedEditors;
                        const labels: Record<string, string> = {
                          auto: "Auto (detect)",
                          system: "System default",
                          code: "VS Code",
                          antigravity: "Antigravity IDE",
                          cursor: "Cursor",
                          zed: "Zed",
                          idea: "IntelliJ IDEA",
                          webstorm: "WebStorm",
                          xcode: "Xcode",
                        };
                        return options.map((ed) => (
                          <option key={ed} value={ed}>
                            {labels[ed] || ed}
                          </option>
                        ));
                      })()}
                    </select>
                  </div>

                  <div className="st-item">
                    <div className="st-item-info">
                      <strong>
                        {studio.settings.local
                          ? "Local chat workspace"
                          : "Project folder"}
                      </strong>
                      <small
                        className="workspace-path"
                        title={studio.settings.workspacePath}
                      >
                        {studio.settings.local
                          ? "Saved on this computer"
                          : studio.settings.workspacePath}
                      </small>
                    </div>
                    <div className="studio-row" style={{ gap: 6 }}>
                      {studio.settings.local && (
                        <button className="studio-btn sm" onClick={revealLocal}>
                          <FolderOpen />
                          Reveal
                        </button>
                      )}
                      <button
                        className="studio-btn sm"
                        disabled={locked}
                        onClick={changeFolder}
                      >
                        Change folder…
                      </button>
                    </div>
                  </div>
                </div>

                <GeneralDesktopSettings flash={flash} />
              </>
            )}

            {section === "appearance" && (
              <AppearanceSettings flash={flash} />
            )}

            {section === "shortcuts" && (
              <ShortcutsSettings mod={mod} flash={flash} />
            )}

            {section === "permissions" && (
              <>
                <div className="studio-pane-head">
                  <div>
                    <h3>Command approvals</h3>
                    <p>
                      Review commands that can run without asking again. Change
                      the current mode in the message composer.
                    </p>
                  </div>
                </div>
                <div className="st-group">
                  <div className="st-item">
                    <div className="st-item-info">
                      <strong>Saved approvals · {grants.length}</strong>
                      <small>
                        Session approvals expire when this workspace closes.
                        Project approvals persist until revoked.
                      </small>
                    </div>
                    {!!grants.length && (
                      <div className="studio-row">
                        {confirmClear && (
                          <button
                            className="studio-btn sm"
                            onClick={() => setConfirmClear(false)}
                          >
                            Cancel
                          </button>
                        )}
                        <button
                          className="studio-btn danger sm"
                          disabled={locked}
                          onClick={() =>
                            confirmClear ? void revoke() : setConfirmClear(true)
                          }
                        >
                          {confirmClear ? "Confirm revocation" : "Revoke all"}
                        </button>
                      </div>
                    )}
                  </div>
                  <ApprovalForm {...{ call, flash, studio, locked }} />
                  {!grants.length && (
                    <div className="st-item">
                      <small>
                        You can also save approvals from a permission prompt by
                        choosing “Allow for this session” or “Always allow this
                        exact command”.
                      </small>
                    </div>
                  )}
                  {grants.map(({ scope, key }) => (
                    <div className="st-item" key={scope + key}>
                      <div className="st-item-info">
                        <strong
                          className="studio-mono"
                          style={{ overflowWrap: "anywhere" }}
                        >
                          {key.replace(/^cmd:/, "")}
                        </strong>
                        <small>
                          {scope === "session" ? "Session" : "Project"}
                        </small>
                      </div>
                      <button
                        className="studio-btn sm"
                        disabled={locked}
                        onClick={() => void revoke(scope, key)}
                      >
                        <Trash2 />
                        Revoke
                      </button>
                    </div>
                  ))}
                </div>
              </>
            )}
            {section === "context" && (
              <>
                <div className="studio-pane-head">
                  <div>
                    <h3>Chat context</h3>
                    <p>Choose which information accompanies your messages.</p>
                  </div>
                </div>
                <div className="st-group">
                  <div className="st-item">
                    <div className="st-item-info">
                      <strong>Antigravity context</strong>
                      <small>
                        Choose Native to keep the personal instructions you set
                        up in Antigravity. Choose Minimal to ask it to skip
                        those defaults, for example if your usual coding
                        preferences conflict with this project. Tria still sends
                        project rules and pinned notes. Switching starts a new
                        Antigravity conversation and keeps your Tria chat.
                      </small>
                    </div>
                    <div className="studio-seg">
                      <button
                        className={!studio.settings.leanAgy ? "active" : ""}
                        onClick={() => void update({ leanAgy: false })}
                      >
                        Native
                      </button>
                      <button
                        className={studio.settings.leanAgy ? "active" : ""}
                        onClick={() => void update({ leanAgy: true })}
                      >
                        Minimal
                      </button>
                    </div>
                  </div>
                </div>
                <Pins {...{ call, flash, studio, locked }} />
              </>
            )}

            {(section === "models" || section === "context") && (
              <>
                {section === "models" ? (
                  <div className="studio-pane-head">
                    <div>
                      <h3>Workflow defaults</h3>
                      <p>
                        Choose who plans, writes and reviews code in the
                        built-in workflow. These choices also fill in new
                        workflow steps. Saved workflows keep their own settings.
                      </p>
                    </div>
                  </div>
                ) : (
                  <>
                    <div className="studio-pane-head">
                      <div>
                        <h3>Prompt improvement</h3>
                        <p>
                          Optionally rewrite a request before sending it to your
                          coding model. Each rewrite sends the prompt to the
                          selected model and uses extra tokens.
                        </p>
                      </div>
                    </div>
                    <div className="st-group">
                      <div className="st-item">
                        <div className="st-item-info">
                          <strong>Rewrite requests · Experimental</strong>
                          <small>
                            {studio.settings.improve === "preview"
                              ? "Choose between the original and rewritten request before sending."
                              : studio.settings.improve === "always"
                                ? "Use the rewritten request automatically."
                                : "Send your request as written."}
                          </small>
                        </div>
                        <div className="studio-seg">
                          {(["off", "preview", "always"] as const).map(
                            (val) => (
                              <button
                                key={val}
                                className={
                                  studio.settings.improve === val
                                    ? "active"
                                    : ""
                                }
                                onClick={() => void update({ improve: val })}
                              >
                                {val === "off"
                                  ? "Off"
                                  : val === "preview"
                                    ? "Preview"
                                    : "Always"}
                              </button>
                            ),
                          )}
                        </div>
                      </div>
                    </div>
                  </>
                )}
                {(section === "models" ||
                  studio.settings.improve !== "off") && (
                  <div className="st-group">
                    {roleLabels
                      .filter((role) =>
                        section === "models"
                          ? role.id !== "improve"
                          : role.id === "improve" &&
                            studio.settings.improve !== "off",
                      )
                      .map((role) => {
                        const route = studio.roles[role.id];
                        return (
                          <div key={role.id} className="st-item stack">
                            <div className="studio-row spread">
                              <div className="st-item-info">
                                <strong>{role.label}</strong>
                                <small>{role.desc}</small>
                              </div>
                              <div className="studio-seg">
                                <button
                                  className={!route ? "active" : ""}
                                  onClick={() =>
                                    void update({ clearRole: role.id })
                                  }
                                >
                                  Use chat model
                                </button>
                                <button
                                  className={route ? "active" : ""}
                                  disabled={!studio.available.length}
                                  onClick={() => {
                                    const a = studio.available.includes(
                                      studio.settings.agent,
                                    )
                                      ? studio.settings.agent
                                      : studio.available[0];
                                    void update({
                                      role: {
                                        role: role.id,
                                        a,
                                        model: studio.choices[a] || "",
                                        effort:
                                          studio.efforts[
                                            JSON.stringify([
                                              a,
                                              studio.choices[a] || "",
                                            ])
                                          ] || "",
                                      },
                                    });
                                  }}
                                >
                                  Choose model
                                </button>
                              </div>
                            </div>
                            {!route && (
                              <small className="studio-hint">
                                {studio.providers.find(
                                  (p) => p.id === studio.settings.agent,
                                )?.label || studio.settings.agent}{" "}
                                ·{" "}
                                {studio.choices[studio.settings.agent] ||
                                  "Default model"}{" "}
                                · follows your selection in chat
                              </small>
                            )}
                            {route && (
                              <RouteSelect
                                studio={studio}
                                call={call}
                                cli={route.a}
                                model={route.model}
                                effort={route.effort}
                                onChange={(next) =>
                                  void update({
                                    role: { role: role.id, ...next },
                                  })
                                }
                              />
                            )}
                          </div>
                        );
                      })}
                  </div>
                )}
              </>
            )}

            {section === "providers" && (
              <>
                <ProviderAccounts
                  call={call}
                  studio={studio}
                  accounts={accounts}
                  locked={locked}
                  useProvider={(id) => void update({ agent: id })}
                />
                <ApiProfilesCard call={call} flash={flash} locked={locked} />
              </>
            )}

            {section === "rules" && (
              <>
                <div className="studio-pane-head">
                  <div>
                    <h3>Project rules</h3>
                    <p>
                      {studio.settings.local
                        ? "These files apply to this local chat folder."
                        : "These instructions belong to the current project."}
                    </p>
                  </div>
                </div>
                {!editingRule && (
                  <div className="st-group">
                    {studio.settings.ruleFiles.map((f) => (
                      <div key={f.name} className="st-item">
                        <div className="st-item-info">
                          <strong className="studio-mono">{f.name}</strong>
                          <small>
                            {f.name === "TRIA.md"
                              ? "Sent to every agent"
                              : "Native CLI instruction file"}
                          </small>
                        </div>
                        <div className="studio-row" style={{ gap: 8 }}>
                          <span
                            className={`studio-pill ${f.exists ? "write" : ""}`}
                          >
                            {f.exists ? "Present" : "Not created"}
                          </span>
                          <button
                            className="studio-btn sm"
                            onClick={() => void openRule(f.name)}
                          >
                            {studio.settings.mode === "plan"
                              ? "View"
                              : f.exists
                                ? "Edit"
                                : "Create"}
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
                {editingRule && (
                  <div className="studio-card">
                    <div className="studio-row spread">
                      <strong className="studio-mono">
                        {editingRule.name}
                      </strong>
                      <button
                        className="studio-btn ghost icon"
                        aria-label="Close editor"
                        onClick={() => setEditingRule(null)}
                      >
                        <X />
                      </button>
                    </div>
                    <textarea
                      className="studio-textarea studio-mono"
                      aria-label="Rule content"
                      autoFocus
                      readOnly={studio.settings.mode === "plan"}
                      style={{
                        height: "clamp(210px,39vh,410px)",
                        overflowY: "auto",
                      }}
                      value={editingRule.content}
                      onChange={(e) =>
                        setEditingRule({
                          ...editingRule,
                          content: e.target.value,
                        })
                      }
                    />
                    <div className="studio-row">
                      <button
                        className="studio-btn primary sm"
                        disabled={locked || studio.settings.mode === "plan"}
                        onClick={() => void saveRule()}
                      >
                        Save {editingRule.name}
                      </button>
                      <button
                        className="studio-btn sm"
                        onClick={() => setEditingRule(null)}
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                )}

                <IgnoreEditor {...{ call, flash, studio, locked }} />
              </>
            )}
            {section === "mcp" && (
              <>
                <div className="studio-pane-head">
                  <div>
                    <h3>MCP servers</h3>
                    <p>
                      Manage the selected CLI’s servers without changing the CLI
                      used for chat.
                    </p>
                  </div>
                </div>
                <div className="st-group">
                  <div className="st-item">
                    <select
                      className="studio-select"
                      aria-label="MCP provider"
                      disabled={mcpBusy}
                      value={provider}
                      onChange={(e) => {
                        setProvider(e.target.value);
                        setRemoving(false);
                        setMcpOutput("");
                      }}
                    >
                      {studio.providers
                        .filter((p) => p.installed && !["free","api"].includes(p.id))
                        .map((p) => (
                          <option value={p.id} key={p.id}>
                            {p.label}
                          </option>
                        ))}
                    </select>
                    <button
                      className="studio-btn"
                      disabled={mcpBusy || !studio.available.includes(provider)}
                      onClick={() => void runMcp("mcp.list")}
                    >
                      {mcpBusy ? "Working…" : "List servers"}
                    </button>
                  </div>
                  {mcpOutput && (
                    <div className="st-item stack">
                      <pre role="status" className="mcp-output">
                        {mcpOutput}
                      </pre>
                    </div>
                  )}
                </div>
                <div className="studio-card">
                  <strong>HTTP server</strong>
                  <label className="studio-field">
                    Server name
                    <input
                      className="studio-input"
                      placeholder="docs"
                      value={mcpName}
                      onChange={(e) => {
                        setMcpName(e.target.value);
                        setRemoving(false);
                      }}
                    />
                  </label>
                  <label className="studio-field">
                    Endpoint
                    <input
                      className="studio-input"
                      placeholder="https://host/mcp"
                      value={mcpUrl}
                      onChange={(e) => setMcpUrl(e.target.value)}
                    />
                  </label>
                  <small>
                    Use HTTPS or a local HTTP address. Leave credentials out of
                    the URL.
                  </small>
                  <div className="studio-row">
                    <button
                      className="studio-btn primary"
                      disabled={
                        locked ||
                        mcpBusy ||
                        studio.settings.mode === "plan" ||
                        !mcpName.trim() ||
                        !mcpUrl.trim() ||
                        !studio.available.includes(provider)
                      }
                      onClick={() =>
                        void runMcp("mcp.add", { name: mcpName, url: mcpUrl })
                      }
                    >
                      Add server
                    </button>
                    <button
                      className="studio-btn"
                      disabled={mcpBusy || !mcpUrl.trim()}
                      onClick={() => void runMcp("mcp.test", { url: mcpUrl })}
                    >
                      Test endpoint
                    </button>
                    <i />
                    {removing && (
                      <button
                        className="studio-btn"
                        onClick={() => setRemoving(false)}
                      >
                        Cancel
                      </button>
                    )}
                    <button
                      className="studio-btn danger"
                      disabled={
                        locked ||
                        mcpBusy ||
                        studio.settings.mode === "plan" ||
                        !mcpName.trim() ||
                        !studio.available.includes(provider)
                      }
                      onClick={() =>
                        removing
                          ? void runMcp("mcp.remove", { name: mcpName })
                          : setRemoving(true)
                      }
                    >
                      {removing ? "Confirm removal" : "Remove by name…"}
                    </button>
                  </div>
                </div>
              </>
            )}
            {section === "voice" && (
              <>
                <div className="studio-pane-head">
                  <div>
                    <h3>Voice & fonts</h3>
                    <p>
                      Configure audio routing, dictation, and Ethiopic font
                      rendering.
                    </p>
                  </div>
                </div>

                <div className="st-group">
                  <div className="st-item">
                    <div className="st-item-info">
                      <strong>Audio routing (Audio → Google)</strong>
                      <small>
                        Automatically route audio attachments to Antigravity or
                        Gemini CLI when installed.
                      </small>
                    </div>
                    <button
                      className={`studio-toggle ${studio.settings.audioRouting ? "on" : ""}`}
                      role="switch"
                      aria-checked={studio.settings.audioRouting}
                      aria-label="Audio routing"
                      onClick={() =>
                        void update({
                          audioRouting: !studio.settings.audioRouting,
                        })
                      }
                    />
                  </div>
                  <div className="st-item">
                    <div className="st-item-info">
                      <strong>Dictation</strong>
                      <small>
                        English, Amharic or Apple dictation into the composer (
                        {mod}R).
                      </small>
                    </div>
                    <select
                      className="studio-select"
                      aria-label="Dictation engine"
                      value={studio.settings.voice.selected}
                      onChange={(e) => void update({ voice: e.target.value })}
                    >
                      {studio.settings.voice.choices.map((c) => (
                        <option value={c.id} key={c.id} disabled={!c.available}>
                          {c.label}
                          {!c.available ? " · Setup required" : ""}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="st-item">
                    <div className="st-item-info">
                      <strong>Ethiopic fonts (Amharic)</strong>
                      <small>
                        Install Noto Serif Ethiopic and configure VS Code
                        terminal font fallbacks.
                      </small>
                    </div>
                    <div className="studio-row">
                      {confirmFonts && (
                        <button
                          className="studio-btn sm"
                          onClick={() => setConfirmFonts(false)}
                        >
                          Cancel
                        </button>
                      )}
                      <button
                        className="studio-btn sm"
                        onClick={() =>
                          confirmFonts
                            ? void installFont()
                            : setConfirmFonts(true)
                        }
                      >
                        {confirmFonts ? "Confirm installation" : "Install…"}
                      </button>
                    </div>
                  </div>
                </div>
              </>
            )}

            {section === "usage" && (
              <>
                <div className="studio-pane-head">
                  <div>
                    <h3>Usage & budget</h3>
                    <p>
                      Local token counts for this workspace. Account limits are
                      tracked separately by each provider.
                    </p>
                  </div>
                </div>

                <div className="us-grid">
                  <div className="us-stat">
                    <small>Today (project)</small>
                    <strong>
                      {usageData ? compactNum(usageData.summary.today) : "—"}
                    </strong>
                    <span>
                      {usageData
                        ? usageData.summary.today.toLocaleString("en") +
                          " tokens"
                        : "Loading…"}
                    </span>
                  </div>
                  <div className="us-stat">
                    <small>Last 7 days</small>
                    <strong>
                      {usageData ? compactNum(usageData.summary.seven) : "—"}
                    </strong>
                    <span>
                      {usageData?.summary.missing
                        ? `${usageData.summary.missing} unreported`
                        : "Across all project chats"}
                    </span>
                  </div>
                  <div className="us-stat">
                    <small>This chat (in + out)</small>
                    <strong>
                      {usageData ? compactNum(usageData.session.spent) : "—"}
                    </strong>
                    <span>
                      {usageData
                        ? `In ${fmtNum(usageData.session.input)} · Out ${fmtNum(usageData.session.output)}`
                        : "—"}
                    </span>
                  </div>
                  <div className="us-stat">
                    <small>Cache read</small>
                    <strong>
                      {usageData?.session.cache !== undefined
                        ? compactNum(usageData.session.cache)
                        : "—"}
                    </strong>
                    <span>
                      {usageData
                        ? `${usageData.session.turnsCount} ${usageData.session.turnsCount === 1 ? "turn" : "turns"} in chat`
                        : "—"}
                    </span>
                  </div>
                </div>

                {usageData && (
                  <AccountLimits
                    studio={studio}
                    call={call}
                    claude={usageData.claudeWindow}
                  />
                )}
                {usageData?.savings && usageData.savings.count > 0 && (
                  <div className="st-group">
                    <div className="st-item usage-provider">
                      <div className="studio-row spread">
                        <strong>Prompt reduction · this chat</strong>
                        <span>{usageData.savings.percent}% · {fmtNum(usageData.savings.saved)} B saved</span>
                      </div>
                      <div className="us-bar-track">
                        <div className="us-bar-fill" style={{ width: Math.max(0, usageData.savings.percent) + "%", background: "#89e8b7" }} />
                      </div>
                      <small>{fmtNum(usageData.savings.baseline)} B baseline → {fmtNum(usageData.savings.sent)} B sent across {usageData.savings.count} measured requests</small>
                      <small>Compares repeated rules, notes and standard handoffs. Provider tool calls and billing vary.</small>
                    </div>
                  </div>
                )}
                {usageData && (
                  <div className="st-group">
                    <div className="st-item">
                      <div className="st-item-info">
                        <strong>Usage by provider</strong>
                        <small>Last 7 days · share of recorded tokens</small>
                      </div>
                      <span className="studio-pill">
                        {fmtNum(usageData.summary.seven)} tokens
                      </span>
                    </div>
                    {!usageData.providers.length && (
                      <div className="st-item">
                        No providers or recorded activity yet.
                      </div>
                    )}
                    {usageData.providers.map((row, i) => {
                      const share = usageData.summary.seven
                        ? (100 * row.seven) / usageData.summary.seven
                        : 0;
                      return (
                        <div className="st-item usage-provider" key={row.a}>
                          <div className="studio-row spread">
                            <strong>
                              {studio.providers.find((p) => p.id === row.a)
                                ?.label || row.a}
                            </strong>
                            <span>
                              {!row.count
                                ? "No activity"
                                : row.count === row.missing
                                  ? "Unreported"
                                  : fmtNum(row.seven) +
                                    " · " +
                                    Number(share.toFixed(1)) +
                                    "%"}
                            </span>
                          </div>
                          <div className="us-bar-track">
                            <div
                              className="us-bar-fill"
                              style={{
                                width: share + "%",
                                background: [
                                  "#89e8b7",
                                  "#aaa4f8",
                                  "#89c7ed",
                                  "#eca884",
                                ][i % 4],
                              }}
                            />
                          </div>
                          {!!row.count && (
                            <small>
                              Input {fmtNum(row.input)}　Output{" "}
                              {fmtNum(row.output)}　Cached {fmtNum(row.cache)}
                              {row.missing
                                ? "　" + row.missing + " unreported"
                                : ""}
                            </small>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
                <LimitWarningSetting />

                {usageData && usageData.turns.length > 0 && (
                  <div className="st-group">
                    <div className="st-item">
                      <div className="st-item-info">
                        <strong>Recent turns in this chat</strong>
                        <small>Latest {usageData.turns.length} turns</small>
                      </div>
                    </div>
                    {usageData.turns.map((t, idx) => (
                      <div key={idx} className="us-turn-row">
                        <div className="us-turn-meta">
                          <span className="studio-pill">{t.a}</span>
                          <span style={{ fontSize: 12.5 }}>{t.role}</span>
                          {t.model && (
                            <small className="studio-hint">{t.model}</small>
                          )}
                        </div>
                        <div className="us-turn-tokens">
                          <span>In {fmtNum(t.tokens.input)}</span>
                          <span>Out {fmtNum(t.tokens.output)}</span>
                          {t.tokens.cache !== undefined && (
                            <span>Cache {fmtNum(t.tokens.cache)}</span>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </>
            )}

            {section === "tools" && (
              <>
                <div className="studio-pane-head">
                  <div>
                    <h3>Tools & diagnostics</h3>
                    <p>Check your setup and manage command savings.</p>
                  </div>
                </div>

                <div className="st-group">
                  <div className="st-item">
                    <div className="st-item-info">
                      <strong>Doctor</strong>
                      <small>
                        Checks installed CLIs, authentication, and configured
                        MCP connections.
                      </small>
                    </div>
                    <button
                      className="studio-btn sm"
                      disabled={diagBusy}
                      onClick={() => void runDiag("doctor.run")}
                    >
                      {diagBusy ? "Checking…" : "Run checks"}
                    </button>
                  </div>
                  {diagOut && (
                    <div className="st-item stack">
                      <pre
                        className="studio-mono"
                        style={{
                          margin: 0,
                          maxHeight: 180,
                          overflow: "auto",
                          background: "#141416",
                          padding: 10,
                          borderRadius: 8,
                        }}
                      >
                        {diagOut}
                      </pre>
                    </div>
                  )}
                </div>
                <RtkPanel call={call} studio={studio} locked={locked} />
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
