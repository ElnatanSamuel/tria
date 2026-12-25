import { useEffect, useState, useRef } from "react";
import { RefreshCw } from "lucide-react";
import type { StudioCall, StudioSnapshot } from "./studioTypes";

type Account = {
  status: "in" | "out" | "unknown" | "managed" | "missing";
  label: string;
  canLogout: boolean;
};
type Accounts = Record<string, Account>;
// Keep only status flags in memory for the lifetime of the desktop window.
export function useProviderAccounts(call: StudioCall, ready: boolean) {
  const started = useRef(false);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const [checked, stamp] = useState("");
  const [rows, setRows] = useState<Accounts>({});
  const [message, notify] = useState("");
  const [pending, setPending] = useState("refresh");
  const seq = useRef(0);
  async function refresh() {
    const id = ++seq.current;
    setPending("refresh");
    notify("");
    try {
      const accounts = await call<Accounts>("auth.status");
      if (mounted.current && seq.current === id) {
        setRows(accounts);
        stamp(
          new Date().toLocaleTimeString([], {
            hour: "numeric",
            minute: "2-digit",
          }),
        );
      }
    } catch {
      if (mounted.current && seq.current === id) {
        notify("Could not check accounts. Refresh to retry.");
      }
    } finally {
      if (mounted.current && seq.current === id) setPending("");
    }
  }
  useEffect(() => {
    if (!ready || started.current) return;
    started.current = true;
    void refresh();
  }, [ready]);
  async function openAccount(provider: string, confirm = false) {
    const request = ++seq.current;
    setPending(provider);
    notify("");
    try {
      await call("auth.open", { provider, confirm });
      if (request === seq.current)
        notify("Finish setup in Terminal, then refresh.");
    } catch (e) {
      if (request === seq.current) notify(String(e));
    } finally {
      if (request === seq.current) setPending("");
    }
  }
  async function logout(id: string) {
    const request = ++seq.current;
    setPending(id);
    notify("");
    try {
      const account = await call<Account>("auth.logout", {
        provider: id,
        confirm: true,
      });
      if (seq.current === request) {
        setRows((prev) => ({ ...prev, [id]: account }));
        if (account.status !== "out")
          notify("Logout requested. Refresh to verify the account.");
      }
    } catch (e) {
      if (seq.current === request)
        notify(e instanceof Error ? e.message : String(e));
    } finally {
      if (seq.current === request) setPending("");
    }
  }
  return { rows, checked, pending, message, refresh, openAccount, logout };
}

function ApiConnection({
  call,
  locked,
  route,
  selected,
  useProvider,
}: {
  call: StudioCall;
  locked: boolean;
  route?: string;
  selected: boolean;
  useProvider: (id: string) => void;
}) {
  const [editing, edit] = useState(false);
  const [pending, wait] = useState(false);
  const [error, report] = useState("");
  const disabled = locked || pending;
  async function change(form?: HTMLFormElement) {
    if (disabled) return;
    report("");
    wait(true);
    try {
      if (form) {
        const fields = new FormData(form);
        await call("api.configure", Object.fromEntries(fields));
        form.reset();
      } else await call("api.disconnect");
      edit(false);
    } catch (e) {
      report(
        e instanceof Error ? e.message : "Could not change the API connection.",
      );
    } finally {
      wait(false);
    }
  }
  return (
    <div className="st-group">
      <div className="st-item">
        <div className="st-item-info">
          <strong>
            Chat Completions API {selected && route && "· Selected"}
          </strong>
          <small>
            {route || "Bring your own OpenAI compatible endpoint (OpenRouter, Groq, DeepSeek, Ollama, LM Studio, vLLM)"} · Plan and
            Manual · Text only
          </small>
        </div>
        <div className="studio-row">
          {route && !selected && (
            <button
              type="button"
              className="studio-btn sm"
              disabled={disabled}
              onClick={() => useProvider("api")}
            >
              Use
            </button>
          )}
          <button
            type="button"
            className="studio-btn sm"
            disabled={disabled}
            onClick={() => {
              report("");
              if (route) void change();
              else edit(!editing);
            }}
          >
            {route ? "Disconnect" : editing ? "Cancel" : "Add API key"}
          </button>
        </div>
      </div>
      {editing && (
        <form
          className="st-item-info"
          style={{ padding: "0 16px 16px", display: "grid", gap: 12 }}
          autoComplete="off"
          onSubmit={(e) => {
            e.preventDefault();
            void change(e.currentTarget);
          }}
        >
          <label className="studio-field">
            Base URL
            <input
              required
              className="studio-input"
              name="base"
              type="url"
              placeholder="https://api.example.com/v1"
            />
          </label>
          <label className="studio-field">
            Model ID
            <input
              required
              className="studio-input"
              name="model"
              placeholder="Provider model ID"
            />
          </label>
          <label className="studio-field">
            API key
            <input
              className="studio-input"
              type="password"
              autoComplete="new-password"
              name="secret"
              placeholder="Optional for local servers"
            />
          </label>
          <small>
            The key stays in memory until this workspace worker closes. Each
            request asks before sharing context. Attach text files for review.
            No shell or automatic file access.
          </small>
          <button type="submit" className="studio-btn" disabled={disabled}>
            Use API
          </button>
        </form>
      )}
      {error && (
        <div className="st-item" role="alert">
          {error}
        </div>
      )}
    </div>
  );
}

export function ProviderAccounts({
  call,
  studio,
  accounts,
  locked,
  useProvider,
}: {
  call: StudioCall;
  studio: StudioSnapshot;
  accounts: ReturnType<typeof useProviderAccounts>;
  locked: boolean;
  useProvider: (id: string) => void;
}) {
  const [confirm, setConfirm] = useState("");
  const [deployAccts, setDeployAccts] = useState<
    { id: string; label: string; status: string; text: string }[]
  >([]);
  const [deployLoading, setDeployLoading] = useState(false);
  const [deployNote, setDeployNote] = useState("");
  const [confirmDeployInstall, setConfirmDeployInstall] = useState<string | null>(null);

  const lastDeployCheck = useRef(0);
  const refreshDeployAccts = () => {
    lastDeployCheck.current = Date.now();
    setDeployLoading(true);
    void call<{ id: string; label: string; status: string; text: string }[]>("deploy.accounts")
      .then((res) => setDeployAccts(Array.isArray(res) ? res : []))
      .catch(() => {})
      .finally(() => setDeployLoading(false));
  };

  const connectDeploy = (service: string, mode: "login" | "install") => {
    setDeployNote("");
    setConfirmDeployInstall(null);
    void call("deploy.connect", { service, mode, confirm: mode === "install" })
      .then(() => setDeployNote("Finish in Terminal, then return here to auto-refresh."))
      .catch((e) => setDeployNote(String(e)));
  };

  useEffect(() => {
    refreshDeployAccts();
    const onFocus = () => {
      if (Date.now() - lastDeployCheck.current > 5000) refreshDeployAccts();
    };
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, []);
  const { rows, checked, pending, message, refresh, openAccount, logout } =
    accounts;
  const clear = () => setConfirm("");
  useEffect(() => {
    if (!pending && !Object.keys(rows).length) void refresh();
  }, []);
  return (
    <>
      <div className="studio-pane-head accounts-heading">
        <div>
          <h3>Providers & authentication</h3>
          <p>
            {checked && "Last checked at " + checked + ". "}Refresh after
            signing in or out outside Tria.
          </p>
        </div>
        <button
          className="studio-btn sm"
          disabled={!!pending}
          onClick={() => {
            clear();
            void refresh();
          }}
        >
          <RefreshCw />
          Refresh
        </button>
      </div>
      {message && <p role="status">{message}</p>}
      <ApiConnection
        call={call}
        locked={locked}
        route={studio.providers.find((p) => p.id === "api")?.route}
        selected={studio.settings.agent === "api"}
        useProvider={useProvider}
      />
      <div className="st-group">
        {studio.providers
          .filter((p) => {
            if (p.id === "api") return false;
            if (p.id === "free") return false;
            if (p.id === "gemini") return p.installed;
            return true;
          })
          .map((p) => {
            const gateway = p.id === "free",
              account = rows[p.id],
              checking = pending === "refresh" && !account,
              missing = account?.status === "missing";
            const label = gateway
              ? p.available
                ? "Configured"
                : "Not configured"
              : checking
                ? "Checking…"
                : account?.label || "Status unverified";
            const info = gateway
              ? p.route || "Configure your endpoint in Claude settings."
              : account?.status === "managed"
                ? "Credentials come from provider settings or the environment."
                : account?.status === "unknown"
                  ? "This CLI did not confirm its sign-in state."
                  : account?.status === "in" && !account.canLogout
                    ? "Manage this account in the native CLI."
                    : missing
                      ? p.pkg || p.guide
                      : p.id;
            return (
              <div key={p.id} className="st-item" data-provider={p.id}>
                <div className="st-item-info">
                  <div className="studio-row" style={{ gap: 8 }}>
                    <strong>{p.label}</strong>
                    <span
                      className={
                        "studio-pill " + (label === "Signed in" ? "write" : "")
                      }
                    >
                      {label}
                    </span>
                    {studio.settings.agent === p.id && (
                      <span className="studio-pill read">Selected</span>
                    )}
                  </div>
                  <small>
                    {confirm === p.id
                      ? missing
                        ? "Install " + p.pkg + " in Terminal?"
                        : "Log out of " +
                          p.label +
                          " on this computer? This also signs out the native CLI."
                      : info}
                  </small>
                </div>
                <div className="studio-row" style={{ gap: 6 }}>
                  {confirm === p.id ? (
                    <>
                      <button
                        className="studio-btn sm"
                        onClick={() => setConfirm("")}
                      >
                        Cancel
                      </button>
                      <button
                        className="studio-btn sm danger"
                        disabled={locked || !!pending}
                        onClick={() => {
                          clear();
                          void (missing
                            ? openAccount(p.id, true)
                            : logout(p.id));
                        }}
                      >
                        {missing ? "Confirm install" : "Confirm logout"}
                      </button>
                    </>
                  ) : (
                    <>
                      {p.available &&
                        !pending &&
                        (gateway ||
                          account?.status === "in" ||
                          (account?.status === "managed" &&
                            account.label === "Signed in · external")) &&
                        studio.settings.agent !== p.id && (
                          <button
                            className="studio-btn sm"
                            disabled={locked}
                            onClick={() => useProvider(p.id)}
                          >
                            Use
                          </button>
                        )}
                      {!gateway &&
                        !checking &&
                        account &&
                        (account.canLogout ? (
                          <button
                            className="studio-btn sm"
                            disabled={!!pending || locked}
                            onClick={() => setConfirm(p.id)}
                          >
                            {pending === p.id ? "Logging out…" : "Log out"}
                          </button>
                        ) : (
                          ((missing && p.pkg) ||
                            account.status === "out" ||
                            account.status === "unknown") && (
                            <button
                              className="studio-btn sm"
                              disabled={!!pending || locked}
                              onClick={() =>
                                missing
                                  ? setConfirm(p.id)
                                  : account.status === "out"
                                    ? openAccount(p.id)
                                    : refresh()
                              }
                            >
                              {missing
                                ? "Install…"
                                : account.status === "out"
                                  ? "Sign in"
                                  : "Retry"}
                            </button>
                          )
                        ))}
                    </>
                  )}
                </div>
              </div>
            );
          })}
      </div>

      <div className="st-group">
        <div className="st-item">
          <div className="st-item-info">
            <strong>Connected Deploy & Git Services</strong>
            <small>
              Uses your official local CLIs (GitHub, Vercel, Supabase, Cloudflare,
              Fly.io, Railway). Keys stay in each CLI&apos;s own credential store.
            </small>
          </div>
          <button
            type="button"
            className="studio-btn sm"
            disabled={deployLoading}
            onClick={refreshDeployAccts}
          >
            {deployLoading ? "Checking…" : "Refresh"}
          </button>
        </div>
        {deployNote && <div className="st-item"><small>{deployNote}</small></div>}
        {deployAccts.map((svc) => (
          <div key={svc.id} className="st-item">
            <div className="st-item-info">
              <strong>{svc.label}</strong>
              <small>{svc.text}</small>
            </div>
            <div className="studio-row" style={{ gap: 6 }}>
              {svc.status === "in" ? (
                <span className="studio-pill" style={{ color: "#4ac93b" }}>
                  Connected
                </span>
              ) : confirmDeployInstall === svc.id ? (
                <>
                  <button
                    type="button"
                    className="studio-btn sm"
                    onClick={() => setConfirmDeployInstall(null)}
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    className="studio-btn sm primary"
                    disabled={locked}
                    onClick={() => connectDeploy(svc.id, "install")}
                  >
                    Install in Terminal
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  className="studio-btn sm"
                  disabled={locked}
                  onClick={() =>
                    svc.status === "missing"
                      ? setConfirmDeployInstall(svc.id)
                      : connectDeploy(svc.id, "login")
                  }
                >
                  {svc.status === "missing" ? "Install…" : "Sign in"}
                </button>
              )}
            </div>
          </div>
        ))}
      </div>
    </>
  );
}
