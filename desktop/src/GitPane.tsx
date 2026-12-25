import { useEffect, useState } from "react";
import type { StudioCall } from "./studioTypes";

type GitOverview = {
  branch: string;
  header: string;
  staged: number;
  unstaged: number;
  untracked: number;
  worktrees: { path: string; head?: string; branch?: string }[];
  commits: string[];
  branches: string[];
  readiness?: { secretsClean: boolean; changedCount: number; largePr: boolean };
  prePr?: { base: string; files: string[] };
  deployPresets?: { id: string; label: string; file: string; detected: boolean; secrets: string[] }[];
  ci: {
    files: string[];
    runs: { databaseId: number; displayTitle: string; status: string; conclusion: string; headBranch: string }[];
    ghError: string;
  };
};

export function GitPane({
  call,
  locked,
  run,
}: {
  call: StudioCall;
  locked: boolean;
  run: (s: string) => void;
}) {
  const [gitData, setGitData] = useState<GitOverview | null>(null);
  const [gitBusy, setGitBusy] = useState(false);
  const [gitMsg, setGitMsg] = useState("");
  const [gitCommitMsg, setGitCommitMsg] = useState("");
  const [newBranch, setNewBranch] = useState("");
  const [mergeBranch, setMergeBranch] = useState("");
  const [squashMerge, setSquashMerge] = useState(true);
  const [deployTarget, setDeployTarget] = useState("ci");
  const [liveDeployTarget, setLiveDeployTarget] = useState("vercel");
  const [liveDeployEnv, setLiveDeployEnv] = useState<"preview" | "production">("preview");
  const [confirmProdDeploy, setConfirmProdDeploy] = useState(false);
  const [recentDeploys, setRecentDeploys] = useState<{ provider: string; summary: string }[]>([]);
  const [connectPrompt, setConnectPrompt] = useState<string>("");
  const [prTitle, setPrTitle] = useState("");
  const [prPush, setPrPush] = useState(true);

  const refreshGit = async () => {
    setGitBusy(true);
    setGitMsg("");
    try {
      const [ov, rec] = await Promise.all([
        call<GitOverview>("git.overview"),
        call<{ provider: string; summary: string }[]>("deploy.recent").catch(() => []),
      ]);
      setGitData(ov);
      setRecentDeploys(Array.isArray(rec) ? rec : []);
    } catch (e) {
      setGitMsg(String(e));
    } finally {
      setGitBusy(false);
    }
  };

  useEffect(() => {
    void refreshGit();
  }, []);

  return (
    <div style={{ padding: 12, overflow: "auto", flex: 1, display: "flex", flexDirection: "column", gap: 12, fontSize: 12 }}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
        <strong>{gitData?.header || "Git"}</strong>
        <div style={{ display: "flex", gap: 6 }}>
          <button
            type="button"
            className="studio-btn sm primary"
            disabled={locked || gitBusy}
            title="Audit touched files → Verify → Commit → PR"
            onClick={() => run("/git ship")}
          >
            Ship PR
          </button>
          <button type="button" className="studio-btn sm" disabled={gitBusy} onClick={() => void refreshGit()}>
            {gitBusy ? "Loading…" : "Refresh"}
          </button>
        </div>
      </div>
      {gitMsg && (
        <div role="status" style={{ padding: "6px 8px", borderRadius: 6, background: "rgba(255,255,255,0.06)", display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
          <span>{gitMsg}</span>
          {connectPrompt && (
            <button
              type="button"
              className="studio-btn sm primary"
              onClick={() => {
                const svc = connectPrompt;
                setConnectPrompt("");
                void call("deploy.connect", { service: svc, mode: "login" })
                  .then(() => setGitMsg(`Finish ${svc} login in Terminal, then retry.`))
                  .catch((e) => setGitMsg(String(e)));
              }}
            >
              Sign in ({connectPrompt})
            </button>
          )}
        </div>
      )}
      {gitData && (
        <>
          <div style={{ opacity: 0.78 }}>
            {gitData.staged} staged · {gitData.unstaged} modified · {gitData.untracked} untracked
          </div>
          <div style={{ display: "flex", gap: 6 }}>
            <input
              className="studio-input"
              style={{ flex: 1, fontSize: 12 }}
              aria-label="Branch or worktree name"
              placeholder="feat/new-branch"
              value={newBranch}
              onChange={(e) => setNewBranch(e.target.value)}
            />
            <button
              type="button"
              className="studio-btn sm"
              disabled={gitBusy || !newBranch.trim()}
              onClick={() => {
                setGitBusy(true);
                void call("git.switch", { branch: newBranch.trim(), create: true })
                  .then(() => {
                    setNewBranch("");
                    return refreshGit();
                  })
                  .catch((e) => setGitMsg(String(e)))
                  .finally(() => setGitBusy(false));
              }}
            >
              Branch
            </button>
            <button
              type="button"
              className="studio-btn sm"
              disabled={locked || gitBusy || !newBranch.trim()}
              onClick={() => {
                setGitBusy(true);
                void call("git.worktreeAdd", { branch: newBranch.trim() })
                  .then(() => {
                    setNewBranch("");
                    return refreshGit();
                  })
                  .catch((e) => setGitMsg(String(e)))
                  .finally(() => setGitBusy(false));
              }}
            >
              + Tree
            </button>
          </div>

          <div>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 4 }}>
              <strong>Worktree Tree</strong>
              <div style={{ display: "flex", gap: 4 }}>
                <button
                  type="button"
                  className="studio-btn sm"
                  disabled={locked || gitBusy}
                  title="Rebase current branch onto main/master (0 tokens)"
                  onClick={() => {
                    setGitBusy(true);
                    void call("git.sync")
                      .then((r: unknown) => {
                        const res = r as { ok: boolean; base?: string; upToDate?: boolean; conflicts?: string[] };
                        setGitMsg(
                          res.ok
                            ? res.upToDate
                              ? `Already on ${res.base}`
                              : `Synced with ${res.base} (0 tokens)`
                            : `Rebase conflicts with ${res.base}: ${(res.conflicts || []).join(", ")}`,
                        );
                        return refreshGit();
                      })
                      .catch((e) => setGitMsg(String(e)))
                      .finally(() => setGitBusy(false));
                  }}
                >
                  Sync main
                </button>
                <button
                  type="button"
                  className="studio-btn sm"
                  disabled={locked || gitBusy}
                  title="Remove merged Tria worktrees & branches"
                  onClick={() => {
                    setGitBusy(true);
                    void call("git.prune")
                      .then((r: unknown) => {
                        const res = r as { removedTrees?: string[]; deletedBranches?: string[] };
                        setGitMsg(
                          `Pruned ${res.removedTrees?.length || 0} worktrees, ${res.deletedBranches?.length || 0} merged branches`,
                        );
                        return refreshGit();
                      })
                      .catch((e) => setGitMsg(String(e)))
                      .finally(() => setGitBusy(false));
                  }}
                >
                  Prune
                </button>
              </div>
            </div>
            {gitData.worktrees.map((w) => (
              <div key={w.path} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 6, padding: "3px 0" }}>
                <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }} title={w.path}>
                  {w.branch || "?"} ({w.head || ""}) · {w.path.split(/[\\/]/).pop()}
                </span>
                {w.path.includes(".tria") && (
                  <button
                    type="button"
                    className="studio-btn sm"
                    disabled={locked || gitBusy}
                    onClick={() => {
                      setGitBusy(true);
                      void call("git.worktreeRemove", { path: w.path })
                        .then(() => refreshGit())
                        .catch((e) => setGitMsg(String(e)))
                        .finally(() => setGitBusy(false));
                    }}
                  >
                    Remove
                  </button>
                )}
              </div>
            ))}
          </div>

          <div style={{ display: "flex", gap: 6 }}>
            <input
              className="studio-input"
              style={{ flex: 1, fontSize: 12 }}
              aria-label="Commit message"
              placeholder="Commit message (secret scan)"
              value={gitCommitMsg}
              onChange={(e) => setGitCommitMsg(e.target.value)}
            />
            <button
              type="button"
              className="studio-btn sm"
              disabled={locked || gitBusy || !gitCommitMsg.trim()}
              onClick={() => {
                setGitBusy(true);
                void call("git.commit", { message: gitCommitMsg.trim(), stageAll: true })
                  .then((r: unknown) => {
                    setGitCommitMsg("");
                    setGitMsg("Committed: " + ((r as { commit?: string })?.commit || "ok"));
                    return refreshGit();
                  })
                  .catch((e) => setGitMsg(String(e)))
                  .finally(() => setGitBusy(false));
              }}
            >
              Commit
            </button>
          </div>

          <div style={{ display: "grid", gap: 4 }}>
            <div style={{ display: "flex", gap: 6 }}>
              <select
                className="studio-select"
                style={{ flex: 1, fontSize: 12 }}
                aria-label="Branch to merge"
                value={mergeBranch}
                onChange={(e) => setMergeBranch(e.target.value)}
              >
                <option value="">Merge branch into {gitData.branch}…</option>
                {gitData.branches.filter((b) => b !== gitData.branch).map((b) => (
                  <option key={b} value={b}>{b}</option>
                ))}
              </select>
              <button
                type="button"
                className="studio-btn sm"
                disabled={locked || gitBusy || !mergeBranch}
                onClick={() => {
                  setGitBusy(true);
                  void call("git.merge", { branch: mergeBranch, squash: squashMerge })
                    .then((r: unknown) => {
                      const res = r as { ok: boolean; conflicts?: string[] };
                      setGitMsg(
                        res.ok
                          ? `${squashMerge ? "Squash-merged" : "Merged"} ${mergeBranch} cleanly (0 tokens)`
                          : `Merge conflicts in: ${(res.conflicts || []).join(", ")}`,
                      );
                      setMergeBranch("");
                      return refreshGit();
                    })
                    .catch((e) => setGitMsg(String(e)))
                    .finally(() => setGitBusy(false));
                }}
              >
                Merge
              </button>
            </div>
            <label style={{ display: "flex", alignItems: "center", gap: 6, opacity: 0.8 }}>
              <input type="checkbox" checked={squashMerge} onChange={(e) => setSquashMerge(e.target.checked)} />
              Squash merge into 1 clean commit
            </label>
          </div>

          <div style={{ display: "grid", gap: 6 }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 6 }}>
              <strong>Pull Request (gh)</strong>
              {!!gitData.prePr?.files.length && (
                <button
                  type="button"
                  className="studio-btn sm"
                  disabled={locked || gitBusy}
                  title="Run targeted /ship audit & fix on touched files"
                  onClick={() => {
                    const list = gitData.prePr!.files.slice(0, 30).join(", ");
                    run(`/ship Audit and fix only these touched files (vs ${gitData.prePr!.base}): ${list}`);
                  }}
                >
                  Audit {gitData.prePr.files.length} touched
                </button>
              )}
            </div>
            {gitData.readiness && (
              <small style={{ opacity: 0.8 }}>
                {gitData.readiness.secretsClean ? "✓ Secret scan clean" : "✗ Secret detected"} ·{" "}
                {gitData.readiness.changedCount} changed files
                {gitData.readiness.largePr ? " (⚠ large PR >15 files)" : ""}
              </small>
            )}
            <div style={{ display: "flex", gap: 6 }}>
              <input
                className="studio-input"
                style={{ flex: 1, fontSize: 12 }}
                aria-label="PR title"
                placeholder="PR title…"
                value={prTitle}
                onChange={(e) => setPrTitle(e.target.value)}
              />
              <button
                type="button"
                className="studio-btn sm"
                disabled={locked || gitBusy}
                onClick={() => {
                  setGitBusy(true);
                  void call("git.push", { confirm: true })
                    .then((r: unknown) => {
                      setGitMsg("Pushed branch: " + ((r as { branch?: string })?.branch || "ok"));
                      return refreshGit();
                    })
                    .catch((e) => setGitMsg(String(e)))
                    .finally(() => setGitBusy(false));
                }}
              >
                Push
              </button>
              <button
                type="button"
                className="studio-btn sm"
                disabled={locked || gitBusy || !prTitle.trim()}
                onClick={() => {
                  setGitBusy(true);
                  void call("git.createPr", {
                    title: prTitle.trim(),
                    body: gitData.commits.slice(0, 5).join("\n"),
                    push: prPush,
                    confirm: true,
                  })
                    .then((r: unknown) => {
                      setPrTitle("");
                      setGitMsg("PR created: " + ((r as { url?: string })?.url || "done"));
                      setConnectPrompt("");
                      return refreshGit();
                    })
                    .catch((e) => {
                      const msg = String(e);
                      setGitMsg(msg);
                      if (/github|gh|login|auth/i.test(msg)) setConnectPrompt("github");
                    })
                    .finally(() => setGitBusy(false));
                }}
              >
                Create PR
              </button>
            </div>
            <label style={{ display: "flex", alignItems: "center", gap: 6, opacity: 0.8 }}>
              <input type="checkbox" checked={prPush} onChange={(e) => setPrPush(e.target.checked)} />
              Push current branch before creating PR
            </label>
          </div>

          <div style={{ display: "grid", gap: 6 }}>
            <strong>CI/CD & Deploy ({gitData.ci.files.length} workflows)</strong>
            <div style={{ display: "flex", gap: 6 }}>
              <select
                className="studio-select"
                style={{ flex: 1, fontSize: 12 }}
                aria-label="CI/CD or deploy preset"
                value={deployTarget}
                onChange={(e) => setDeployTarget(e.target.value)}
              >
                {(gitData.deployPresets || [{ id: "ci", label: "PR Quality Gate (ci.yml)", file: "ci.yml", detected: true, secrets: [] }]).map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.label}{p.detected && p.id !== "ci" && p.id !== "release" ? " (detected)" : ""}
                  </option>
                ))}
              </select>
              <button
                type="button"
                className="studio-btn sm"
                disabled={locked || gitBusy}
                onClick={() => {
                  const preset = gitData.deployPresets?.find((p) => p.id === deployTarget);
                  const exists = preset ? gitData.ci.files.includes(preset.file) : false;
                  setGitBusy(true);
                  void call("git.deployGenerate", { target: deployTarget, overwrite: exists })
                    .then((r: unknown) => {
                      const res = r as { path: string; secrets?: string[] };
                      setGitMsg(
                        `Created ${res.path}` +
                          (res.secrets?.length
                            ? ` · Add GitHub Secrets: ${res.secrets.join(", ")}`
                            : " · No extra secrets needed"),
                      );
                      return refreshGit();
                    })
                    .catch((e) => setGitMsg(String(e)))
                    .finally(() => setGitBusy(false));
                }}
              >
                Generate
              </button>
            </div>
            {(() => {
              const sel = gitData.deployPresets?.find((p) => p.id === deployTarget);
              if (!sel?.secrets.length) return null;
              return (
                <small style={{ opacity: 0.78 }}>
                  Required GitHub Secrets: {sel.secrets.join(", ")}
                </small>
              );
            })()}
            {gitData.ci.runs.length ? (
              gitData.ci.runs.map((r) => (
                <div key={r.databaseId} style={{ opacity: 0.85, padding: "2px 0" }}>
                  {r.conclusion || r.status} · {r.headBranch}: {r.displayTitle}
                </div>
              ))
            ) : (
              <small style={{ opacity: 0.7 }}>{gitData.ci.ghError || "No recent CI runs."}</small>
            )}
          </div>

          <div style={{ display: "grid", gap: 6, borderTop: "1px solid rgba(255,255,255,0.08)", paddingTop: 10 }}>
            <strong>Live Deploy (Official CLIs)</strong>
            <div style={{ display: "flex", gap: 6 }}>
              <select
                className="studio-select"
                style={{ flex: 1, fontSize: 12 }}
                aria-label="Deploy provider"
                value={liveDeployTarget}
                onChange={(e) => {
                  setLiveDeployTarget(e.target.value);
                  setConfirmProdDeploy(false);
                }}
              >
                <option value="vercel">Vercel</option>
                <option value="supabase">Supabase (db push)</option>
                <option value="cloudflare">Cloudflare (wrangler)</option>
                <option value="fly">Fly.io</option>
                <option value="railway">Railway</option>
              </select>
              <select
                className="studio-select"
                style={{ fontSize: 12 }}
                aria-label="Deploy environment"
                value={liveDeployEnv}
                onChange={(e) => {
                  setLiveDeployEnv(e.target.value as "preview" | "production");
                  setConfirmProdDeploy(false);
                }}
              >
                <option value="preview">Preview</option>
                <option value="production">Production</option>
              </select>
              <button
                type="button"
                className="studio-btn sm primary"
                disabled={locked || gitBusy}
                onClick={() => {
                  if (liveDeployEnv === "production" && !confirmProdDeploy) {
                    setConfirmProdDeploy(true);
                    return;
                  }
                  setConfirmProdDeploy(false);
                  setGitBusy(true);
                  void call("deploy.run", { target: liveDeployTarget, env: liveDeployEnv, confirm: true })
                    .then((r: unknown) => {
                      const res = r as { target: string; env: string; url?: string };
                      setGitMsg(
                        `Deployed ${res.target} (${res.env})` + (res.url ? `: ${res.url}` : ""),
                      );
                      setConnectPrompt("");
                      return refreshGit();
                    })
                    .catch((e) => {
                      const msg = String(e);
                      setGitMsg(msg);
                      if (/install|sign in|login|auth/i.test(msg))
                        setConnectPrompt(liveDeployTarget);
                    })
                    .finally(() => setGitBusy(false));
                }}
              >
                {liveDeployEnv === "production" && confirmProdDeploy ? "Confirm Prod" : "Deploy"}
              </button>
            </div>
            {recentDeploys.map((d) => (
              <div key={d.provider} style={{ padding: "4px 6px", borderRadius: 6, background: "rgba(255,255,255,0.04)" }}>
                <strong>{d.provider}</strong>
                <pre style={{ margin: "2px 0 0", fontSize: 11, opacity: 0.8 }}>{d.summary}</pre>
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
