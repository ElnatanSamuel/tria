import { useState } from "react";
import {
  Plus,
  Upload,
  Save,
  Trash2,
  Copy,
  Download,
  Play,
  Check,
  X,
  Users,
  BookOpen,
} from "lucide-react";
import {
  nameError,
  type StudioCall,
  type StudioSnapshot,
  type StudioStep,
} from "./studioTypes";
import { RouteSelect } from "./RouteSelect";

const blankSpecialist = (): StudioStep => ({
  instruction: "",
  write: false,
});

export function AgentsStudio({
  studio,
  call,
  run,
  close,
  locked,
}: {
  studio: StudioSnapshot;
  call: StudioCall;
  run: (command: string) => void;
  close: () => void;
  locked: boolean;
}) {
  const [tab, setTab] = useState<"specialists" | "skills">("specialists");
  const first = studio.specialists[0];
  const [original, setOriginal] = useState(first?.name || "");
  const [name, setName] = useState(first?.name || "");
  const [step, setStep] = useState<StudioStep>(
    first ? structuredClone(first.step) : blankSpecialist(),
  );
  const [note, setNote] = useState(first?.note || "");
  const [pinned, setPinned] = useState(Boolean(first?.step.a));
  const [selectedSkill, setSelectedSkill] = useState(studio.skills[0]?.name || "");
  const [dirty, setDirty] = useState(false);
  const [toast, setToast] = useState<{ text: string; err?: boolean } | null>(null);
  const [importOpen, setImportOpen] = useState(false);
  const [importText, setImportText] = useState("");
  const [exportText, setExportText] = useState("");
  const [confirmDelete, setConfirmDelete] = useState(false);

  const flash = (text: string, err = false) => setToast({ text, err });
  const normalizedName = name.trim().replace(/^\//, "").toLowerCase();
  const invalidName = nameError(name, studio, "specialist", original);
  const canSave = !invalidName && step.instruction.trim().length > 0;
  const activeSkill = studio.skills.find((s) => s.name === selectedSkill);

  function loadSpecialist(spName: string) {
    const found = studio.specialists.find((s) => s.name === spName);
    if (!found) return;
    setTab("specialists");
    setOriginal(found.name);
    setName(found.name);
    setStep(structuredClone(found.step));
    setNote(found.note || "");
    setPinned(Boolean(found.step.a));
    setDirty(false);
    setImportOpen(false);
    setExportText("");
    setConfirmDelete(false);
    setToast(null);
  }

  function startNew(attachedSkill = "") {
    setTab("specialists");
    setOriginal("");
    setName("");
    setStep({
      instruction: attachedSkill
        ? `Apply /${attachedSkill} with focus on:`
        : "",
      write: false,
      ...(attachedSkill ? { skill: attachedSkill } : {}),
    });
    setNote("");
    setPinned(false);
    setDirty(true);
    setImportOpen(false);
    setExportText("");
    setConfirmDelete(false);
    setToast(null);
  }

  function patchStep(patch: Partial<StudioStep>) {
    setStep((prev) => ({ ...prev, ...patch }));
    setDirty(true);
  }

  async function save() {
    if (!canSave) return;
    const payload: StudioStep = {
      instruction: step.instruction.trim(),
      write: step.write,
      ...(step.skill ? { skill: step.skill } : {}),
      ...(pinned
        ? {
            a: step.a || studio.available[0] || studio.settings.agent,
            model: step.model || "",
            ...(step.effort ? { effort: step.effort } : {}),
          }
        : {}),
    };
    try {
      const res = await call<{ name: string }>("specialist.save", {
        name: normalizedName,
        original: original || undefined,
        step: payload,
        note,
      });
      setOriginal(res.name);
      setName(res.name);
      setDirty(false);
      flash(`Saved /${res.name}`);
    } catch (e) {
      flash(e instanceof Error ? e.message : String(e), true);
    }
  }

  async function remove() {
    if (!original) return;
    try {
      await call("specialist.delete", { name: original });
      setConfirmDelete(false);
      const rest = studio.specialists.filter((s) => s.name !== original);
      if (rest[0]) loadSpecialist(rest[0].name);
      else startNew();
      flash(`Deleted /${original}`);
    } catch (e) {
      flash(e instanceof Error ? e.message : String(e), true);
    }
  }

  async function handleExport() {
    if (!original) return;
    try {
      const res = await call<{ json: string }>("specialist.export", {
        name: original,
      });
      setExportText(res.json);
      await navigator.clipboard?.writeText(res.json).catch(() => {});
      flash("Copied JSON");
    } catch (e) {
      flash(e instanceof Error ? e.message : String(e), true);
    }
  }

  async function handleImport() {
    try {
      const res = await call<{ name: string; step: StudioStep }>(
        "specialist.import",
        { raw: importText, commit: true },
      );
      setOriginal(res.name);
      setName(res.name);
      setStep(res.step);
      setPinned(Boolean(res.step.a));
      setImportOpen(false);
      setImportText("");
      setDirty(false);
      flash(`Imported /${res.name}`);
    } catch (e) {
      flash(e instanceof Error ? e.message : String(e), true);
    }
  }

  return (
    <div className="studio-backdrop" onClick={close}>
      <div
        className="studio-modal"
        role="dialog"
        aria-modal="true"
        aria-label="Specialists and skills"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="studio-header">
          <h2>
            <Users />
            Agents
          </h2>
          <span className="studio-sub">
            Agents use instructions, permissions and optional skills
          </span>
          <i />
          {toast && (
            <span className={`studio-toast ${toast.err ? "err" : ""}`}>
              {toast.text}
            </span>
          )}
          <button className="studio-btn ghost icon" aria-label="Close" onClick={close}>
            <X />
          </button>
        </div>

        <div className="studio-body">
          <div className="studio-rail narrow">
            <div className="studio-rail-top">
              <button className="studio-btn primary" onClick={() => startNew()}>
                <Plus />
                Create agent
              </button>
              <button
                className="studio-btn sm"
                onClick={() => {
                  setImportOpen((v) => !v);
                  setExportText("");
                }}
              >
                <Upload />
                Import JSON…
              </button>
              <div className="studio-seg full">
                <button
                  style={{ fontSize: 11.5, whiteSpace: "nowrap" }}
                  className={tab === "specialists" ? "active" : ""}
                  onClick={() => {
                    setTab("specialists");
                    setImportOpen(false);
                  }}
                >
                  Agents ({studio.specialists.length})
                </button>
                <button
                  style={{ fontSize: 11.5, whiteSpace: "nowrap" }}
                  className={tab === "skills" ? "active" : ""}
                  onClick={() => {
                    setTab("skills");
                    setImportOpen(false);
                  }}
                >
                  Skills ({studio.skills.length})
                </button>
              </div>
            </div>

            <div className="studio-rail-scroll">
              {tab === "specialists" ? (
                <>
                  <div className="studio-section-label">Profiles</div>
                  {studio.specialists.map((sp) => (
                    <button
                      key={sp.name}
                      className={`studio-rail-item ${original === sp.name && !importOpen ? "active" : ""}`}
                      onClick={() => loadSpecialist(sp.name)}
                    >
                      <span className="item-title">
                        <span className="studio-mono">/{sp.name}</span>
                        <i />
                        <span className={`wf-mode ${sp.step.write ? "edit" : "read"}`}>
                          {sp.step.write ? "edit" : "read"}
                        </span>
                      </span>
                      <span className="item-meta">
                        {sp.resolved.a} / {sp.resolved.model || "default"}
                        {sp.step.skill ? ` · /${sp.step.skill}` : ""}
                      </span>
                    </button>
                  ))}
                </>
              ) : (
                <>
                  <div className="studio-section-label">SKILL.md files</div>
                  {!studio.skills.length ? (
                    <div className="studio-hint" style={{ padding: "8px 10px" }}>
                      No skills found in `.tria/skills`, `.agents/skills`, `.claude/skills`, `.gemini/skills`, or `.codex/skills`.
                    </div>
                  ) : (
                    studio.skills.map((sk) => (
                      <button
                        key={sk.name}
                        className={`studio-rail-item ${selectedSkill === sk.name ? "active" : ""}`}
                        onClick={() => setSelectedSkill(sk.name)}
                      >
                        <span className="item-title">
                          <span className="studio-mono">/{sk.name}</span>
                          <i />
                          <small>{sk.source}</small>
                        </span>
                        {sk.description && (
                          <span className="item-meta">{sk.description}</span>
                        )}
                      </button>
                    ))
                  )}
                </>
              )}
            </div>
          </div>

          <div className="studio-pane">
            {importOpen ? (
              <div className="studio-card">
                <div className="studio-row spread">
                  <strong>Import specialist JSON</strong>
                  <label className="studio-btn sm" style={{ cursor: "pointer" }}>
                    Choose file…
                    <input
                      type="file"
                      accept=".json,application/json"
                      hidden
                      onChange={async (e) => {
                        const file = e.target.files?.[0];
                        if (file) setImportText(await file.text());
                      }}
                    />
                  </label>
                </div>
                <textarea
                  className="studio-textarea studio-mono"
                  style={{ minHeight: 210 }}
                  placeholder='{"version":1,"name":"mobile-qa","steps":[{"a":"codex","instruction":"...","write":false}]}'
                  value={importText}
                  onChange={(e) => setImportText(e.target.value)}
                />
                <div className="studio-row">
                  <button
                    className="studio-btn primary"
                    disabled={!importText.trim()}
                    onClick={handleImport}
                  >
                    <Upload />
                    Import & save
                  </button>
                  <button className="studio-btn" onClick={() => setImportOpen(false)}>
                    Cancel
                  </button>
                </div>
              </div>
            ) : tab === "skills" ? (
              activeSkill ? (
                <div className="studio-card">
                  <div className="studio-row spread">
                    <div>
                      <h3 style={{ margin: 0 }} className="studio-mono">
                        <BookOpen style={{ verticalAlign: -3, marginRight: 6 }} />
                        /{activeSkill.name}
                      </h3>
                      <small className="studio-hint">{activeSkill.path}</small>
                    </div>
                    <span className="studio-pill">{activeSkill.source}</span>
                  </div>
                  {activeSkill.description && (
                    <div className="studio-hint">{activeSkill.description}</div>
                  )}
                  <div className="studio-row">
                    <button
                      className="studio-btn primary sm"
                      disabled={locked}
                      onClick={() => {
                        close();
                        run(`/${activeSkill.name} `);
                      }}
                    >
                      <Play />
                      Use in chat
                    </button>
                    <button
                      className="studio-btn sm"
                      onClick={() => startNew(activeSkill.name)}
                    >
                      <Plus />
                      Wrap as specialist
                    </button>
                  </div>
                </div>
              ) : (
                <div className="studio-empty">
                  <BookOpen style={{ width: 28, height: 28 }} />
                  <div>Select a skill on the left to inspect it.</div>
                </div>
              )
            ) : (
              <>
                <div className="studio-row spread">
                  <div className="wf-name-bar compact" style={{ flex: 1, maxWidth: 260 }}>
                    <span>/</span>
                    <input
                      placeholder="specialist-name"
                      value={name}
                      onChange={(e) => {
                        setName(e.target.value.replace(/^\//, "").toLowerCase());
                        setDirty(true);
                      }}
                    />
                  </div>
                  <div className="studio-row" style={{ gap: 6 }}>
                    {original && (
                      <>
                        <button
                          className="studio-btn sm"
                          disabled={locked || dirty}
                          onClick={() => {
                            close();
                            run(`/${original} `);
                          }}
                        >
                          <Play style={{ width: 12, height: 12 }} />
                          Use
                        </button>
                        <button
                          className="studio-btn ghost icon"
                          title="Duplicate"
                          onClick={() => {
                            setOriginal("");
                            setName(normalizedName + "-copy");
                            setDirty(true);
                          }}
                        >
                          <Copy />
                        </button>
                        <button
                          className="studio-btn ghost icon"
                          title="Export JSON"
                          onClick={handleExport}
                        >
                          <Download />
                        </button>
                      </>
                    )}
                    <button
                      className={`studio-btn sm ${dirty || !original ? "primary" : ""}`}
                      disabled={!canSave}
                      onClick={save}
                    >
                      {dirty || !original ? <Save /> : <Check />}
                      {dirty || !original ? "Save" : "Saved"}
                    </button>
                  </div>
                </div>
                {invalidName && <span className="studio-error">{invalidName}</span>}

                {exportText && (
                  <div className="studio-card">
                    <div className="studio-row spread">
                      <strong>Exported JSON</strong>
                      <button className="studio-btn sm" onClick={() => setExportText("")}>
                        Close
                      </button>
                    </div>
                    <pre className="studio-mono" style={{ margin: 0, maxHeight: 140, overflow: "auto" }}>
                      {exportText}
                    </pre>
                  </div>
                )}

                <div className="wf-inspector-grid">
                  <div className="studio-field">
                    <label>Permissions</label>
                    <select
                      className="studio-select"
                      aria-label="Specialist permissions"
                      value={step.write ? "edit" : "read"}
                      onChange={(e) =>
                        patchStep({ write: e.target.value === "edit" })
                      }
                    >
                      <option value="read">Read only</option>
                      <option value="edit">Edit (follows mode)</option>
                    </select>
                  </div>

                  <div className="studio-field">
                    <label>Attached skill</label>
                    <select
                      className="studio-select"
                      value={step.skill || ""}
                      onChange={(e) => patchStep({ skill: e.target.value })}
                    >
                      <option value="">None</option>
                      {studio.skills.map((sk) => (
                        <option key={sk.name} value={sk.name}>
                          /{sk.name} ({sk.source})
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="studio-field">
                  <label>CLI / Model routing</label>
                  <div className="studio-seg full">
                    <button
                      className={!pinned ? "active" : ""}
                      onClick={() => {
                        setPinned(false);
                        setDirty(true);
                      }}
                    >
                      Follow current
                    </button>
                    <button
                      className={pinned ? "active" : ""}
                      onClick={() => {
                        setPinned(true);
                        patchStep({
                          a: step.a || studio.settings.agent || studio.available[0] || "",
                        });
                      }}
                    >
                      Pin route
                    </button>
                  </div>
                  <small className="studio-hint">
                    {pinned
                      ? "Pin route locks this specialist to a specific CLI, model, and effort."
                      : `Follow current uses your active chat CLI and model (${studio.settings.agent || "none"}${studio.settings.model ? " / " + studio.settings.model : " / default"}).`}
                  </small>
                </div>

                {pinned && (
                  <RouteSelect
                    studio={studio}
                    call={call}
                    cli={step.a || ""}
                    model={step.model || ""}
                    effort={step.effort || ""}
                    onChange={(next) => patchStep(next)}
                  />
                )}

                <div className="studio-field">
                  <label>Instructions</label>
                  <textarea
                    className="studio-textarea"
                    style={{ minHeight: 170 }}
                    placeholder="Describe this specialist’s role, constraints, and expected output…"
                    value={step.instruction}
                    onChange={(e) => patchStep({ instruction: e.target.value })}
                  />
                </div>

                <div className="studio-field">
                  <label>Project notes (this repository only)</label>
                  <textarea
                    className="studio-textarea"
                    style={{ minHeight: 72 }}
                    placeholder="Optional extra context for this project…"
                    value={note}
                    onChange={(e) => {
                      setNote(e.target.value);
                      setDirty(true);
                    }}
                  />
                </div>

                {original && (
                  <div className="studio-row" style={{ marginTop: "auto" }}>
                    {confirmDelete ? (
                      <>
                        <button className="studio-btn danger sm" onClick={remove}>
                          Confirm delete /{original}
                        </button>
                        <button className="studio-btn sm" onClick={() => setConfirmDelete(false)}>
                          Cancel
                        </button>
                      </>
                    ) : (
                      <button
                        className="studio-btn ghost sm"
                        style={{ color: "#ff9c96" }}
                        onClick={() => setConfirmDelete(true)}
                      >
                        <Trash2 style={{ width: 13, height: 13 }} />
                        Delete /{original}
                      </button>
                    )}
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
