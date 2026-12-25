import { useState } from "react";
import {
  Plus,
  Save,
  Trash2,
  Copy,
  Download,
  Upload,
  ArrowUp,
  ArrowDown,
  X,
  Layers,
  Check,
  GripVertical,
  CornerUpLeft,
  ChevronRight,
} from "lucide-react";
import {
  nameError,
  type StudioCall,
  type StudioSnapshot,
  type StudioStep,
} from "./studioTypes";
import { RouteSelect } from "./RouteSelect";

const presets: {
  id: string;
  label: string;
  write: boolean;
  role: "plan" | "code" | "review";
  instruction: string;
}[] = [
  {
    id: "plan",
    label: "Plan",
    write: false,
    role: "plan",
    instruction: "Inspect the project and propose a small, clear implementation plan.",
  },
  {
    id: "audit",
    label: "Audit",
    write: false,
    role: "review",
    instruction: "Audit the requested scope and report findings with file paths and evidence.",
  },
  {
    id: "code",
    label: "Code",
    write: true,
    role: "code",
    instruction: "Implement the requested changes and run relevant tests.",
  },
  {
    id: "frontend",
    label: "Frontend Polish",
    write: true,
    role: "code",
    instruction: "Token-lean UI pass: strip UI bloat and generic boilerplate, refine hierarchy, typography, spacing, contrast, and keyboard/ARIA accessibility, then verify the build.",
  },
  {
    id: "qa",
    label: "QA",
    write: false,
    role: "review",
    instruction: "Verify the changes, check edge cases, run available tests and report verdict.",
  },
  {
    id: "review",
    label: "Review",
    write: false,
    role: "review",
    instruction: "Review the diff for regressions and missing tests. Rank findings by impact.",
  },
];

function defaultStep(
  studio: StudioSnapshot,
  role: "plan" | "code" | "review",
  instruction: string,
  write: boolean,
  extra?: Partial<StudioStep>,
): StudioStep {
  const pinned = studio.roles[role];
  const a = pinned?.a || studio.settings.agent || studio.available[0] || "";
  const model = pinned?.a ? pinned.model : studio.choices[a] || "";
  const effort = pinned?.a
    ? pinned.effort
    : studio.efforts[JSON.stringify([a, model])] || "";
  return { a, model, effort, instruction, write, ...extra };
}

function stepTitle(step: StudioStep): string {
  if (step.skill) return "/" + step.skill;
  const text = step.instruction.trim();
  if (!text) return step.write ? "Edit step" : "Read step";
  const lower = text.toLowerCase();
  if (lower.startsWith("inspect ") || lower.startsWith("plan")) return "Plan";
  if (lower.startsWith("audit")) return "Audit";
  if (lower.startsWith("implement") || lower.startsWith("fix ") || lower.startsWith("code")) return "Code";
  if (lower.startsWith("verify") || lower.startsWith("qa")) return "QA";
  if (lower.startsWith("review")) return "Review";
  return text.split(/[.\n]/)[0].slice(0, 28) + (text.length > 28 ? "…" : "");
}

function condLabel(after?: string, retries?: number): string | null {
  if (!after || after === "always") return null;
  if (after === "ask") return "Ask me";
  if (after === "stopPass") return "Clean → Stop";
  if (after === "stopFail") return "Issues → Stop";
  if (after === "skipPass") return "Clean → Skip next";
  if (after === "skipFail") return "Issues → Skip next";
  if (after === "retry") return `Retry prev ×${retries || 1}`;
  return null;
}

export function WorkflowStudio({
  run,locked,
  studio,
  call,
  close,
}: {
  studio: StudioSnapshot;
  call: StudioCall;
  run: (command: string) => void;
  close: () => void;
  locked: boolean;
}) {
  const initial = studio.workflows[0];
  const [original, setOriginal] = useState(initial?.name || "");
  const [name, setName] = useState(initial?.name || "");
  const [steps, setSteps] = useState<StudioStep[]>(
    initial
      ? structuredClone(initial.steps)
      : [defaultStep(studio, "plan", presets[0].instruction, false)],
  );
  const [selected, setSelected] = useState(0);
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [dropIndex, setDropIndex] = useState<number | null>(null);
  const [dirty, setDirty] = useState(!initial);
  const [saving, setSaving] = useState(false);
  const [toast, setToast] = useState<{ text: string; err?: boolean } | null>(null);
  const [importOpen, setImportOpen] = useState(false);
  const [importText, setImportText] = useState("");
  const [exportText, setExportText] = useState("");
  const [confirmDelete, setConfirmDelete] = useState(false);

  const flash = (text: string, err = false) => setToast({ text, err });
  const normalizedName = name.trim().replace(/^\//, "").toLowerCase();
  const invalidName = nameError(name, studio, "workflow", original);
  const stepErrors = steps.map((s, i) => {
    if (!s.a) return "Choose a CLI";
    if (!s.skill && !s.instruction.trim()) return "Add instructions";
    if (i === 0 && s.after === "retry") return "Step 1 cannot retry";
    return "";
  });
  const canSave =
    !saving &&
    !invalidName &&
    steps.length > 0 &&
    stepErrors.every((e) => !e) &&
    studio.available.length > 0;

  const activeIndex = Math.min(selected, Math.max(0, steps.length - 1));
  const activeStep = steps[activeIndex];
  const matchedProfile=studio.specialists.find(sp=>activeStep?.instruction==="/"+sp.name+" · "+sp.step.instruction);
  const matchedPreset=matchedProfile?"/"+matchedProfile.name:
    presets.find(p=>p.instruction===activeStep?.instruction&&p.write===activeStep?.write)?.id||"";

  function loadWorkflow(wName: string) {
    const found = studio.workflows.find((w) => w.name === wName);
    if (!found) return;
    setOriginal(found.name);
    setName(found.name);
    setSteps(structuredClone(found.steps));
    setSelected(0);
    setDirty(false);
    setImportOpen(false);
    setExportText("");
    setConfirmDelete(false);
    setToast(null);
  }

  function startNew() {
    setOriginal("");
    setName("");
    setSteps([defaultStep(studio, "plan", presets[0].instruction, false)]);
    setSelected(0);
    setDirty(true);
    setImportOpen(false);
    setExportText("");
    setConfirmDelete(false);
    setToast(null);
  }

  function template(ids:number[],verify=false){
    startNew();
    const skill=studio.skills.find(s=>s.name==="ponytail-audit");
    setSteps(ids.map((id,i)=>{
      const p=presets[id];
      const step=defaultStep(studio,p.role,p.instruction,p.write);
      if(p.id==="audit"&&skill)step.skill=skill.name;
      if(ids[0]===1 && p.id==="code")step.instruction="Fix the verified audit findings, run relevant tests and report unresolved issues.";
      if(verify && i===0)step.after="stopPass";
      if(verify && i===2){step.after="retry";step.retries=1}
      return step;
    }));
  }

  function updateStep(index: number, patch: Partial<StudioStep>) {
    setSteps((prev) => prev.map((s, i) => (i === index ? { ...s, ...patch } : s)));
    setDirty(true);
  }

  function addStep() {
    const role = steps.length === 0 ? "plan" : "code";
    const preset = steps.length === 0 ? presets[0] : presets[2];
    const nextStep = defaultStep(studio, role, preset.instruction, preset.write);
    setSteps((prev) => [...prev, nextStep]);
    setSelected(steps.length);
    setDirty(true);
  }

  function reorderStep(from: number, to: number) {
    if (from === to || from < 0 || to < 0 || from >= steps.length || to >= steps.length) return;
    setSteps((prev) => {
      const next = [...prev];
      const [item] = next.splice(from, 1);
      next.splice(to, 0, item);
      return next;
    });
    setSelected(to);
    setDirty(true);
  }

  function duplicateStep(index: number) {
    setSteps((prev) => {
      const next = [...prev];
      next.splice(index + 1, 0, structuredClone(prev[index]));
      return next;
    });
    setSelected(index + 1);
    setDirty(true);
  }

  function removeStep(index: number) {
    if (steps.length <= 1) return;
    setSteps((prev) => prev.filter((_, i) => i !== index));
    setSelected((prev) => Math.max(0, Math.min(prev, steps.length - 2)));
    setDirty(true);
  }

  async function save() {
    if (!canSave) return;
    setSaving(true);
    try {
      const res = await call<{ name: string }>("workflow.save", {
        name: normalizedName,
        original: original || undefined,
        steps,
      });
      setOriginal(res.name);
      setName(res.name);
      setDirty(false);
      flash(`Saved /${res.name}`);
    } catch (e) {
      flash(e instanceof Error ? e.message : String(e), true);
    } finally {
      setSaving(false);
    }
  }

  async function remove() {
    if (!original) return;
    try {
      await call("workflow.delete", { name: original });
      setConfirmDelete(false);
      const rest = studio.workflows.filter((w) => w.name !== original);
      if (rest[0]) loadWorkflow(rest[0].name);
      else startNew();
      flash(`Deleted /${original}`);
    } catch (e) {
      flash(e instanceof Error ? e.message : String(e), true);
    }
  }

  async function handleExport() {
    if (!original) return;
    try {
      const res = await call<{ json: string }>("workflow.export", { name: original });
      setExportText(res.json);
      await navigator.clipboard?.writeText(res.json).catch(() => {});
      flash("Copied JSON");
    } catch (e) {
      flash(e instanceof Error ? e.message : String(e), true);
    }
  }

  async function handleImport() {
    try {
      let res: { name: string; steps: StudioStep[] };
      try {
        res = await call<{ name: string; steps: StudioStep[] }>(
          "workflow.import",
          { raw: importText, commit: true },
        );
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        if (!msg.startsWith("Workflow already exists:")) throw e;
        if (!window.confirm(`${msg}. Overwrite it?`)) return;
        res = await call<{ name: string; steps: StudioStep[] }>(
          "workflow.import",
          { raw: importText, commit: true, overwrite: true },
        );
      }
      setOriginal(res.name);
      setName(res.name);
      setSteps(res.steps);
      setSelected(0);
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
        className="studio-modal wf-studio-wide"
        role="dialog"
        aria-modal="true"
        aria-label="Workflows"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="studio-header">
          <h2>
            <Layers />
            Workflows
          </h2>
          <div className="wf-name-bar compact">
            <span>/</span>
            <input
              placeholder="workflow-name"
              value={name}
              onChange={(e) => {
                setName(e.target.value.replace(/^\//, "").toLowerCase());
                setDirty(true);
              }}
            />
          </div>
          {name && invalidName && <span className="studio-error">{invalidName}</span>}
          <i />
          {toast && (
            <span className={`studio-toast ${toast.err ? "err" : ""}`}>
              {toast.text}
            </span>
          )}
          <button
            className={`studio-btn sm ${dirty || !original ? "primary" : ""}`}
            disabled={!canSave}
            onClick={save}
          >
            {dirty || !original ? <Save /> : <Check />}
            {saving ? "Saving…" : dirty || !original ? "Save" : "Saved"}
          </button>
          <button className="studio-btn ghost icon" aria-label="Close" onClick={close}>
            <X />
          </button>
        </div>

        <div className="studio-body">
          {/* Left rail: New / Import / Export + Saved workflows */}
          <div className="studio-rail narrow">
            <div className="studio-rail-top">
              <button className="studio-btn primary" onClick={startNew}>
                <Plus />
                New workflow
              </button>
              <div className="studio-row" style={{ gap: 6 }}>
                <button
                  className="studio-btn sm"
                  style={{ flex: 1 }}
                  onClick={() => {
                    setImportOpen((v) => !v);
                    setExportText("");
                  }}
                >
                  <Upload />
                  Import
                </button>
                <button
                  className="studio-btn sm"
                  style={{ flex: 1 }}
                  disabled={!original}
                  onClick={handleExport}
                >
                  <Download />
                  Export
                </button>
              </div>
            </div>

            <div className="studio-rail-scroll">
              <div className="studio-section-label">
                Templates
              </div>
              <button className="studio-rail-item" onClick={()=>template([1,2])}>Audit → Fix</button>
              <button className="studio-rail-item" onClick={()=>template([0,2,4])}>Plan → Code → Review</button>
              <button className="studio-rail-item" onClick={()=>template([1,2,3],true)}>Audit → Fix → Verify<small>Stop if clean, retry once</small></button>
              <div className="studio-section-label">
                Saved ({studio.workflows.length})
              </div>
              {!studio.workflows.length ? (
                <div className="studio-hint" style={{ padding: "6px 8px" }}>
                  No saved workflows yet.
                </div>
              ) : (
                studio.workflows.map((w) => (
                  <button
                    key={w.name}
                    className={`studio-rail-item ${original === w.name && !importOpen ? "active" : ""}`}
                    onClick={() => loadWorkflow(w.name)}
                  >
                    <span className="item-title">
                      <span className="studio-mono">/{w.name}</span>
                      <i />
                      <small>{w.steps.length}</small>
                    </span>
                    <span className="item-meta">
                      {w.steps.map((s) => (s.skill ? `/${s.skill}` : stepTitle(s))).join(" → ")}
                    </span>
                  </button>
                ))
              )}
            </div>
          </div>

          {/* Center: Clean draggable step list */}
          <div className="wf-canvas">
            {importOpen ? (
              <div className="studio-card" style={{ maxWidth: 500, margin: "24px auto", width: "100%" }}>
                <div className="studio-row spread">
                  <strong>Import workflow JSON</strong>
                  <label className="studio-btn sm" style={{ cursor: "pointer" }}>
                    Pick file…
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
                  style={{ minHeight: 200 }}
                  placeholder='{"version":1,"name":"qa-check","steps":[...]}'
                  value={importText}
                  onChange={(e) => setImportText(e.target.value)}
                />
                <div className="studio-row">
                  <button
                    className="studio-btn primary"
                    disabled={!importText.trim()}
                    onClick={handleImport}
                  >
                    Import & save
                  </button>
                  <button className="studio-btn" onClick={() => setImportOpen(false)}>
                    Cancel
                  </button>
                </div>
              </div>
            ) : (
              <div className="wf-tree">
                {exportText && (
                  <div className="studio-card" style={{ width: "100%", marginBottom: 14 }}>
                    <div className="studio-row spread">
                      <strong>Exported JSON</strong>
                      <button className="studio-btn sm" onClick={() => setExportText("")}>
                        Close
                      </button>
                    </div>
                    <pre className="studio-mono" style={{ margin: 0, maxHeight: 120, overflow: "auto" }}>
                      {exportText}
                    </pre>
                  </div>
                )}

                {steps.map((step, i) => {
                  const cond = condLabel(step.after, step.retries);
                  const isSelected = activeIndex === i;
                  const err = stepErrors[i];

                  return (
                    <div key={i} className="wf-tree-item">
                      {i > 0 && <div className="wf-line" />}

                      <div
                        className={`wf-card ${isSelected ? "selected" : ""} ${dropIndex === i && dragIndex !== i ? "drop-target" : ""}`}
                        draggable
                        onDragStart={(e) => {
                          setDragIndex(i);
                          e.dataTransfer.effectAllowed = "move";
                        }}
                        onDragOver={(e) => {
                          e.preventDefault();
                          if (dropIndex !== i) setDropIndex(i);
                        }}
                        onDrop={(e) => {
                          e.preventDefault();
                          if (dragIndex !== null) reorderStep(dragIndex, i);
                          setDragIndex(null);
                          setDropIndex(null);
                        }}
                        onDragEnd={() => {
                          setDragIndex(null);
                          setDropIndex(null);
                        }}
                        onClick={() => setSelected(i)}
                      >
                        <span className="wf-drag" title="Drag to reorder">
                          <GripVertical style={{ width: 14, height: 14 }} />
                        </span>
                        <span className="wf-index">{i + 1}</span>
                        <div className="wf-card-main">
                          <div className="wf-card-top">
                            <strong>{stepTitle(step)}</strong>
                            <span className={`wf-mode ${step.write ? "edit" : "read"}`}>
                              {step.write ? "edit" : "read"}
                            </span>
                            {cond && (
                              <span className="wf-cond">
                                {step.after === "retry" ? (
                                  <CornerUpLeft style={{ width: 11, height: 11 }} />
                                ) : (
                                  <ChevronRight style={{ width: 11, height: 11 }} />
                                )}
                                {cond}
                              </span>
                            )}
                          </div>
                          <div className="wf-card-sub">
                            {step.a || "pick CLI"}
                            {step.model ? ` · ${step.model}` : ""}
                            {step.effort ? ` · ${step.effort}` : ""}
                            {err ? <span className="studio-error"> · {err}</span> : ""}
                          </div>
                        </div>
                        <div
                          className="wf-card-actions"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <button
                            className="studio-btn ghost icon"
                            title="Move up"
                            disabled={i === 0}
                            onClick={() => reorderStep(i, i - 1)}
                          >
                            <ArrowUp style={{ width: 13, height: 13 }} />
                          </button>
                          <button
                            className="studio-btn ghost icon"
                            title="Move down"
                            disabled={i === steps.length - 1}
                            onClick={() => reorderStep(i, i + 1)}
                          >
                            <ArrowDown style={{ width: 13, height: 13 }} />
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}

                <div className="wf-add-wrap">
                  <button className="studio-btn" onClick={addStep}>
                    <Plus />
                    Add step
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Right: Clean, structured Step Editor */}
          {activeStep && !importOpen && (
            <div className="wf-inspector">
              <div className="wf-inspector-head">
                <div className="studio-row" style={{ gap: 8 }}>
                  <span className="wf-index">{activeIndex + 1}</span>
                  <strong>Step {activeIndex + 1}</strong>
                </div>
              </div>

              <div className="wf-inspector-grid">
                <div className="studio-field">
                  <label>Permissions</label>
                  <select
                    className="studio-select"
                    aria-label="Step permissions"
                    value={activeStep.write ? "edit" : "read"}
                    onChange={(e) =>
                      updateStep(activeIndex, { write: e.target.value === "edit" })
                    }
                  >
                    <option value="read">Read only</option>
                    <option value="edit">Edit (follows mode)</option>
                  </select>
                </div>

                <div className="studio-field">
                  <label>Role preset</label>
                  <select
                    className="studio-select"
                    aria-label="Role preset"
                    value={matchedPreset}
                    onChange={(e) => {
                      const profile=studio.specialists.find(sp=>"/"+sp.name===e.target.value);
                      if(profile){
                        updateStep(activeIndex,{...profile.resolved,skill:profile.step.skill||"",write:profile.step.write,instruction:"/"+profile.name+" · "+profile.step.instruction});
                        return;
                      }
                      const p = presets.find((x) => x.id === e.target.value);
                      if (!p) return;
                      updateStep(activeIndex, {
                        skill: "",
                        instruction: p.instruction,
                        write: p.write,
                      });
                    }}
                  >
                    <option value="">Custom</option>
                    <optgroup label="Specialists">{studio.specialists.map(sp=><option key={sp.name} value={"/"+sp.name}>/{sp.name}</option>)}</optgroup>
                    {presets.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="studio-field">
                <label>CLI / Model / Effort</label>
                <RouteSelect
                  studio={studio}
                  call={call}
                  cli={activeStep.a || ""}
                  model={activeStep.model || ""}
                  effort={activeStep.effort || ""}
                  onChange={(next) => updateStep(activeIndex, next)}
                />
              </div>

              <div className="studio-field">
                <label>Instructions</label>
                <textarea
                  className="studio-textarea"
                  style={{ minHeight: 130 }}
                  placeholder="Describe what this step should do…"
                  value={activeStep.instruction}
                  onChange={(e) =>
                    updateStep(activeIndex, { instruction: e.target.value })
                  }
                />
              </div>

              <div className="wf-inspector-grid">
                <div className="studio-field">
                  <label>Skill (optional)</label>
                  <select
                    className="studio-select"
                    value={activeStep.skill || ""}
                    onChange={(e) =>
                      updateStep(activeIndex, {
                        skill: e.target.value,
                        instruction:
                          activeStep.instruction ||
                          "Apply the selected skill to the requested task.",
                      })
                    }
                  >
                    <option value="">None</option>
                    {studio.skills.map((sk) => (
                      <option key={sk.name} value={sk.name}>
                        /{sk.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="studio-field">
                  <label>After step</label>
                  <select
                    className="studio-select"
                    value={activeStep.after || "always"}
                    onChange={(e) => {
                      const after = e.target.value;
                      updateStep(activeIndex, {
                        after: after === "always" ? undefined : after,
                        retries: after === "retry" ? activeStep.retries || 1 : undefined,
                      });
                    }}
                  >
                    {Object.entries(studio.conditions)
                      .filter(([k]) => activeIndex > 0 || k !== "retry")
                      .map(([k, label]) => (
                        <option key={k} value={k}>
                          {label}
                        </option>
                      ))}
                  </select>
                </div>
              </div>

              {activeStep.after === "retry" && activeIndex > 0 && (
                <div className="studio-field">
                  <label>Max retries</label>
                  <select
                    className="studio-select"
                    value={activeStep.retries || 1}
                    onChange={(e) =>
                      updateStep(activeIndex, { retries: Number(e.target.value) })
                    }
                  >
                    <option value={1}>1 retry</option>
                    <option value={2}>2 retries</option>
                    <option value={3}>3 retries</option>
                  </select>
                </div>
              )}

              <div className="studio-divider" />

              <div className="studio-row" style={{ gap: 8 }}>
                <button
                  className="studio-btn sm"
                  style={{ flex: 1 }}
                  onClick={() => duplicateStep(activeIndex)}
                >
                  <Copy />
                  Duplicate
                </button>
                <button
                  className="studio-btn sm"
                  style={{ flex: 1 }}
                  disabled={steps.length <= 1}
                  onClick={() => removeStep(activeIndex)}
                >
                  <Trash2 />
                  Remove step
                </button>
              </div>

              {original &&
                (confirmDelete ? (
                  <div className="studio-row" style={{ gap: 8 }}>
                    <button
                      className="studio-btn danger sm"
                      style={{ flex: 1 }}
                      onClick={remove}
                    >
                      Confirm delete /{original}
                    </button>
                    <button
                      className="studio-btn sm"
                      onClick={() => setConfirmDelete(false)}
                    >
                      Cancel
                    </button>
                  </div>
                ) : (
                  <button
                    className="studio-btn danger sm"
                    style={{ width: "100%" }}
                    onClick={() => setConfirmDelete(true)}
                  >
                    <Trash2 />
                    Delete workflow
                  </button>
                ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
