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
      if (seq.current === id) {
        setRows(accounts);
        stamp(
          new Date().toLocaleTimeString([], {
            hour: "numeric",
            minute: "2-digit",
          }),
        );
      }
    } catch {
      if (seq.current === id) {
        notify("Could not check accounts. Refresh to retry.");
      }
    } finally {
      if (seq.current === id) setPending("");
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

export function ProviderAccounts({
  studio,
  accounts,
  locked,
  useProvider,
}: {
  studio: StudioSnapshot;
  accounts: ReturnType<typeof useProviderAccounts>;
  locked: boolean;
  useProvider: (id: string) => void;
}) {
  const [confirm, setConfirm] = useState("");
  const { rows, checked, pending, message, refresh, openAccount, logout } =
    accounts;
  const clear = () => setConfirm("");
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
      <div className="st-group">
        {studio.providers.map((p) => {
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
                        void (missing ? openAccount(p.id, true) : logout(p.id));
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
    </>
  );
}
