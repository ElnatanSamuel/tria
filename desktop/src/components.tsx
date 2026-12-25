import { useEffect, useState, useRef } from "react";
import { Message as MarkdownPreview } from "./Message";
import { GitPane } from "./GitPane";
import { DbPane } from "./DbPane";
import {
  X,
  Check,
  FileCode2,
  FilePenLine,
  BookOpen,
  Terminal,
  Sparkles,
  LoaderCircle,
  ArrowUpRight,
  PanelRightClose,
  Undo2,
  RotateCcw,
  Files,
  Globe,
  RefreshCw,
  GitBranch,
  ChevronRight,
  Database,
} from "lucide-react";
import { groupActivitySteps } from "../../src/core/activity-group.mjs";
import type { Question, Step, Change } from "./state";
import type { StudioCall } from "./studioTypes";
export function QuestionBox({
  q,
  answer,
}: {
  q: Question;
  answer: (v: string | number | null) => void;
}) {
  const active =
    q.active ?? q.items?.findIndex((x) => x.startsWith("● ")) ?? -1;
  const [text, set] = useState(""),
    [index, select] = useState(Math.max(0, active));
  const choices = (q.items || [])
    .map((name, i) => ({ name, i }))
    .filter(
      (x) => !q.searchable || x.name.toLowerCase().includes(text.toLowerCase()),
    );
  const box = useRef<HTMLDialogElement>(null);
  const dock = useRef<HTMLDivElement>(null);
  const inline = !q.searchable;
  useEffect(() => {
    if (inline) {
      dock.current?.querySelector<HTMLElement>("input,textarea,strong")?.focus();
      return;
    }
    const el = box.current!;
    el.showModal();
    el.querySelector<HTMLElement>("input,textarea,strong")?.focus();
    return () => el.close();
  }, [inline]);
  useEffect(() => {
    (inline ? dock.current : box.current)
      ?.querySelector(".selected")
      ?.scrollIntoView({ block: "nearest" });
  }, [index, inline]);
  function submit() {
    if (q.free) {
      if (text.trim()) answer(text);
    } else if (choices[index]) answer(choices[index].i);
  }
  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Escape") {
      e.preventDefault();
      answer(null);
      return;
    }
    if (
      !q.free &&
      choices.length &&
      ["ArrowUp", "ArrowDown"].includes(e.key)
    ) {
      e.preventDefault();
      if (e.target instanceof HTMLButtonElement)
        (inline ? dock.current : box.current)
          ?.querySelector<HTMLElement>("strong")
          ?.focus();
      select(
        (index + (e.key === "ArrowDown" ? 1 : -1) + choices.length) %
          choices.length,
      );
    }
    if (
      e.key === "Enter" &&
      !e.shiftKey &&
      !e.nativeEvent.isComposing &&
      !(e.target instanceof HTMLButtonElement)
    ) {
      e.preventDefault();
      submit();
    }
  };
  const body = (
    <>
      <header>
        <strong tabIndex={-1}>
          {q.title === "More tools" ? "Settings & tools" : q.title}
        </strong>
        <i />
        <button aria-label="Cancel" onClick={() => answer(null)}>
          <X />
        </button>
      </header>
      {q.details &&
        (/(?:^|\n)(?:@@ |[+-] )/m.test(q.details) ? (
          <div
            style={{
              maxHeight: 220,
              overflow: "auto",
              borderRadius: 8,
              border: "1px solid rgba(255,255,255,0.1)",
              background: "#131715",
              fontFamily: "var(--mono, monospace)",
              fontSize: 12,
              lineHeight: 1.5,
              padding: "6px 0",
              margin: "6px 0",
            }}
          >
            {q.details.split("\n").map((line, li) => {
              const add = line.startsWith("+") && !line.startsWith("+++");
              const del = line.startsWith("-") && !line.startsWith("---");
              const hdr = line.startsWith("@@");
              return (
                <div
                  key={li}
                  style={{
                    display: "flex",
                    gap: 10,
                    padding: "0 10px",
                    background: add
                      ? "rgba(46, 160, 67, 0.18)"
                      : del
                        ? "rgba(248, 81, 73, 0.18)"
                        : "transparent",
                    color: hdr ? "#79c0ff" : add ? "#aff5b4" : del ? "#ffdcd7" : "inherit",
                    whiteSpace: "pre-wrap",
                    wordBreak: "break-word",
                  }}
                >
                  <span style={{ opacity: 0.4, minWidth: 22, textAlign: "right", userSelect: "none" }}>
                    {li + 1}
                  </span>
                  <span>{line || " "}</span>
                </div>
              );
            })}
          </div>
        ) : (
          <pre>{q.details}</pre>
        ))}
      {q.free ? (
        <>
          <textarea
            placeholder="Your answer"
            value={text}
            onChange={(e) => set(e.target.value)}
          />
          <button className="primary" onClick={submit}>
            Continue
          </button>
        </>
      ) : (
        <>
          {q.searchable && (
            <input
              placeholder="Filter options…"
              value={text}
              onChange={(e) => {
                set(e.target.value);
                select(
                  Math.max(
                    0,
                    (q.items || [])
                      .map((name, i) => ({ name, i }))
                      .filter((x) =>
                        x.name
                          .toLowerCase()
                          .includes(e.target.value.toLowerCase()),
                      )
                      .findIndex((x) => x.i === active),
                  ),
                );
              }}
            />
          )}
          <div className="options">
            {choices.map(({ name, i }, n) => (
              <button
                key={i}
                className={index === n ? "selected" : ""}
                onFocus={() => select(n)}
                onClick={() => answer(i)}
              >
                <span>
                  {active >= 0 ? name.replace(/^● /, "").trim() : name}
                </span>
                {i === active && (
                  <Check aria-label="Current" className="green" />
                )}
              </button>
            ))}
          </div>
          {choices.length > 0 && (
            <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, marginTop: 8 }}>
              <button
                type="button"
                className="studio-btn sm"
                onClick={() => answer(null)}
              >
                Skip <span style={{ opacity: 0.6, marginLeft: 4 }}>Esc</span>
              </button>
              <button
                type="button"
                className="studio-btn sm primary"
                onClick={submit}
              >
                Select <span style={{ opacity: 0.8, marginLeft: 4 }}>↵</span>
              </button>
            </div>
          )}
        </>
      )}
    </>
  );
  if (inline) {
    return (
      <div
        ref={dock}
        className="question-dock"
        role="region"
        aria-label={q.title}
        onKeyDown={onKeyDown}
      >
        {body}
      </div>
    );
  }
  return (
    <dialog
      ref={box}
      onCancel={(e) => {
        e.preventDefault();
        answer(null);
      }}
      onKeyDown={onKeyDown}
    >
      {body}
    </dialog>
  );
}

export function EffortPopover({
  agent,
  model,
  effort,
  eco,
  autoModel = false,
  call,
  onPickModel,
  onSetEffort,
  onToggleEco,
  onToggleAutoModel,
  onClose,
}: {
  agent: string;
  model: string;
  effort: string;
  eco: boolean;
  autoModel?: boolean;
  call: StudioCall;
  onPickModel: () => void;
  onSetEffort: (next: string) => void;
  onToggleEco: () => void;
  onToggleAutoModel?: () => void;
  onClose: () => void;
}) {
  const [levels, setLevels] = useState<string[]>(["low", "medium", "high"]);
  const boxRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!agent) return;
    let alive = true;
    call<{ levels: string[] }>("efforts", { agent, model })
      .then((res) => {
        if (alive && Array.isArray(res?.levels) && res.levels.length)
          setLevels(res.levels);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [agent, model]);

  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      if (boxRef.current && !boxRef.current.contains(e.target as Node))
        onClose();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener("mousedown", onDown);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("mousedown", onDown);
      window.removeEventListener("keydown", onKey);
    };
  }, [onClose]);

  const options = ["", ...levels.filter((x) => x !== "")];
  const activeIdx = Math.max(0, options.indexOf(effort));
  const labelFor = (v: string) =>
    !v ? "Default" : v === "xhigh" ? "XHigh" : v[0].toUpperCase() + v.slice(1);
  const pct = options.length > 1 ? (activeIdx / (options.length - 1)) * 100 : 0;

  return (
    <div
      ref={boxRef}
      role="dialog"
      aria-label="Model, Effort, and Eco mode"
      style={{
        position: "absolute",
        bottom: 46,
        left: "min(120px, max(8px, 100% - 280px))",
        zIndex: 60,
        width: 272,
        maxWidth: "calc(100% - 16px)",
        padding: 12,
        borderRadius: 12,
        background: "#1c1e22",
        border: "1px solid rgba(255,255,255,0.12)",
        boxShadow: "0 12px 32px rgba(0,0,0,0.45)",
        display: "grid",
        gap: 10,
        fontSize: 12.5,
      }}
    >
      <button
        type="button"
        onClick={() => {
          onClose();
          onPickModel();
        }}
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          background: "none",
          border: 0,
          padding: 0,
          color: "inherit",
          cursor: "pointer",
          fontSize: 12.5,
        }}
      >
        <span style={{ opacity: 0.7 }}>Model</span>
        <span style={{ display: "inline-flex", alignItems: "center", gap: 4, fontWeight: 500 }}>
          {model || "Default"}
          <ChevronRight style={{ width: 13, height: 13, opacity: 0.6 }} />
        </span>
      </button>

      <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
        <span style={{ opacity: 0.7 }}>Effort</span>
        <strong>{labelFor(options[activeIdx])}</strong>
      </div>

      <div
        role="slider"
        tabIndex={0}
        aria-label="Reasoning effort"
        aria-valuemin={0}
        aria-valuemax={options.length - 1}
        aria-valuenow={activeIdx}
        aria-valuetext={labelFor(options[activeIdx])}
        onKeyDown={(e) => {
          if (e.key === "ArrowRight" || e.key === "ArrowUp") {
            e.preventDefault();
            onSetEffort(options[Math.min(options.length - 1, activeIdx + 1)]);
          } else if (e.key === "ArrowLeft" || e.key === "ArrowDown") {
            e.preventDefault();
            onSetEffort(options[Math.max(0, activeIdx - 1)]);
          }
        }}
        style={{
          position: "relative",
          height: 28,
          borderRadius: 8,
          background: "#26292f",
          border: "1px solid rgba(255,255,255,0.1)",
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          padding: "0 10px",
          cursor: "pointer",
          outline: "none",
          overflow: "hidden",
        }}
      >
        <div
          aria-hidden="true"
          style={{
            position: "absolute",
            left: 0,
            top: 0,
            bottom: 0,
            width: `calc(${pct}% + ${activeIdx === 0 ? 0 : 12}px)`,
            maxWidth: "100%",
            background: "#4ac93b",
            borderRadius: 7,
            transition: "width 120ms ease",
          }}
        />
        {options.map((opt, idx) => {
          const selected = idx === activeIdx;
          return (
            <button
              key={opt || "__default"}
              type="button"
              title={labelFor(opt)}
              aria-label={`Set effort ${labelFor(opt)}`}
              onClick={() => onSetEffort(opt)}
              style={{
                position: "relative",
                zIndex: 2,
                width: selected ? 14 : 18,
                height: selected ? 18 : 24,
                padding: 0,
                border: 0,
                borderRadius: selected ? 4 : 999,
                background: selected ? "#fff" : "transparent",
                boxShadow: selected ? "0 1px 4px rgba(0,0,0,0.4)" : "none",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                cursor: "pointer",
              }}
            >
              {!selected && (
                <span
                  style={{
                    width: 3,
                    height: 3,
                    borderRadius: 999,
                    background:
                      idx < activeIdx
                        ? "rgba(0,0,0,0.45)"
                        : "rgba(255,255,255,0.35)",
                  }}
                />
              )}
            </button>
          );
        })}
      </div>

      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          paddingTop: 2,
        }}
      >
        <span>Eco mode</span>
        <button
          type="button"
          role="switch"
          aria-checked={eco}
          aria-label="Eco mode"
          onClick={onToggleEco}
          style={{
            width: 36,
            height: 20,
            borderRadius: 999,
            border: 0,
            padding: 2,
            background: eco ? "#2f80ed" : "rgba(255,255,255,0.18)",
            display: "flex",
            alignItems: "center",
            justifyContent: eco ? "flex-end" : "flex-start",
            cursor: "pointer",
            transition: "background 120ms ease",
          }}
        >
          <span
            style={{
              width: 16,
              height: 16,
              borderRadius: 999,
              background: "#fff",
              boxShadow: "0 1px 3px rgba(0,0,0,0.35)",
            }}
          />
        </button>
      </div>
      {onToggleAutoModel && (
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
          }}
        >
          <span>Auto switch</span>
          <button
            type="button"
            role="switch"
            aria-checked={autoModel}
            aria-label="Auto model switching"
            onClick={onToggleAutoModel}
            style={{
              width: 36,
              height: 20,
              borderRadius: 999,
              border: 0,
              padding: 2,
              background: autoModel ? "#4ac93b" : "rgba(255,255,255,0.18)",
              display: "flex",
              alignItems: "center",
              justifyContent: autoModel ? "flex-end" : "flex-start",
              cursor: "pointer",
              transition: "background 120ms ease",
            }}
          >
            <span
              style={{
                width: 16,
                height: 16,
                borderRadius: 999,
                background: "#fff",
                boxShadow: "0 1px 3px rgba(0,0,0,0.35)",
              }}
            />
          </button>
        </div>
      )}
    </div>
  );
}

export function FilesChangedCard({
  files = [],
  onOpenFile,
}: {
  files: Change[];
  onOpenFile?: (path: string) => void;
}) {
  const [expanded, setExpanded] = useState(false);
  if (!files.length) return null;
  const visible = expanded ? files : files.slice(0, 7);
  const more = files.length - visible.length;
  return (
    <div
      style={{
        marginTop: 8,
        padding: "10px 12px",
        borderRadius: 10,
        border: "1px solid rgba(255,255,255,0.1)",
        background: "rgba(255,255,255,0.03)",
        display: "grid",
        gap: 6,
        fontSize: 12.5,
      }}
    >
      <div style={{ display: "flex", alignItems: "center", gap: 6, fontWeight: 500 }}>
        <span>
          {files.length} {files.length === 1 ? "file" : "files"} changed
        </span>
      </div>
      <div style={{ display: "grid", gap: 4 }}>
        {visible.map((f) => (
          <button
            key={f.path}
            type="button"
            className="link"
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: 8,
              textAlign: "left",
              justifyContent: "flex-start",
              textDecoration: "none",
              padding: "1px 0",
            }}
            onClick={() => onOpenFile?.(f.path)}
          >
            <FileCode2 style={{ width: 13, height: 13, opacity: 0.7, flexShrink: 0 }} />
            <span style={{ color: "inherit", opacity: 0.92 }}>{f.path}</span>
            {!!f.added && <span style={{ color: "#4ac93b", fontSize: 11.5 }}>+{f.added}</span>}
            {!!f.removed && <span style={{ color: "#f87171", fontSize: 11.5 }}>−{f.removed}</span>}
          </button>
        ))}
      </div>
      {files.length > 7 && (
        <button
          type="button"
          className="link"
          style={{ fontSize: 12, textAlign: "left", opacity: 0.8 }}
          onClick={() => setExpanded((e) => !e)}
        >
          {expanded ? "Show fewer files" : `See ${more} more ${more === 1 ? "file" : "files"}…`}
        </button>
      )}
    </div>
  );
}

export function Activity({
  steps = [],
  verbose = false,
  busy = false,
  onOpenFile,
}: {
  steps?: Step[];
  verbose?: boolean;
  busy?: boolean;
  onOpenFile?: (path: string) => void;
}) {
  const [openRows, setOpenRows] = useState<Record<number, boolean>>({});
  if (!steps.length) return null;
  const groups = groupActivitySteps(steps);
  return (
    <div className="activity-feed" aria-label="Agent activity">
      {groups.map((g, i) => {
        const isLast = i === groups.length - 1;
        const rowKey = `${g.kind}:${first.eventId || first.detail || i}`;
        const expanded = openRows[rowKey] ?? verbose;
        const first = g.items[0];
        const last = g.items[g.items.length - 1];
        const baseName = (s?: string) =>
          String(s || "").split(/[\\/]/).pop() || String(s || "");

        let verb = first.title;
        let detail = last.detail || "";
        let Icon = Sparkles;
        if (g.kind === "read") {
          Icon = BookOpen;
          verb = "Read";
          detail =
            g.items.length === 1
              ? baseName(first.detail) || "1 file"
              : `${g.items.length} files`;
        } else if (g.kind === "edit") {
          Icon = FilePenLine;
          verb = first.title === "File removed" ? "Removed" : "Edited";
          detail = baseName(first.detail);
        } else if (g.kind === "run") {
          Icon = busy && isLast ? LoaderCircle : Terminal;
          verb = "Running";
          detail = String(first.detail || "").replace(/^\$\s*/, "");
        } else if (g.kind === "think") {
          Icon = Sparkles;
          verb = "Thinking";
          detail = "";
        }

        const hasDetails =
          g.items.length > 1 ||
          Boolean(last.lines?.length) ||
          Boolean(last.detail);

        return (
          <div key={rowKey} className="activity-item">
            <button
              type="button"
              className="activity-row"
              aria-expanded={hasDetails ? expanded : undefined}
              onClick={() =>
                hasDetails &&
                setOpenRows((prev) => ({ ...prev, [rowKey]: !expanded }))
              }
            >
              <span className="activity-icon">
                <Icon className={busy && isLast && g.kind === "run" ? "spin" : ""} />
              </span>
              <span className="activity-label">
                <strong>{verb}</strong>
                {detail && <span> {detail}</span>}
              </span>
              {g.counts && (
                <span className="activity-counts">
                  {g.counts.added > 0 && (
                    <span className="green">+{g.counts.added}</span>
                  )}
                  {g.counts.removed > 0 && (
                    <span className="red">−{g.counts.removed}</span>
                  )}
                </span>
              )}
            </button>
            {expanded && hasDetails && (
              <div className="activity-detail">
                {g.kind === "read" &&
                  g.items.map((it, idx) => (
                    <div key={idx} className="activity-sub">
                      {it.title === "Searching" ? (
                        <>Search: {it.detail || it.title}</>
                      ) : it.detail && onOpenFile ? (
                        <button
                          type="button"
                          className="link"
                          onClick={() => onOpenFile(it.detail)}
                        >
                          {it.detail}
                        </button>
                      ) : (
                        it.detail || it.title
                      )}
                    </div>
                  ))}
                {g.kind === "run" && (
                  <div className="activity-sub mono">{first.detail}</div>
                )}
                {g.kind === "think" &&
                  g.items
                    .filter((it) => it.detail)
                    .map((it, idx) => (
                      <div key={idx} className="activity-sub">
                        {it.detail}
                      </div>
                    ))}
                {g.kind === "edit" && first.lines && (
                  <Diff text={first.lines.join("\n")} />
                )}
                {g.kind === "other" && last.detail && (
                  <div className="activity-sub">{last.detail}</div>
                )}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
function Diff({ text }: { text: string }) {
  let oldLine = 0,
    newLine = 0;
  return (
    <pre className="diff">
      {text.split("\n").map((line, i) => {
        const hunk = /^@@ -(\d+)(?:,\d+)? \+(\d+)/.exec(line);
        if (hunk) {
          oldLine = Number(hunk[1]);
          newLine = Number(hunk[2]);
        }
        const added = line.startsWith("+"),
          removed = line.startsWith("-");
        const numbered =
          !hunk &&
          (added || removed || line.startsWith(" ")) &&
          (oldLine || newLine);
        const number = numbered ? (removed ? oldLine : newLine) : "";
        if (numbered && !added) oldLine++;
        if (numbered && !removed) newLine++;
        return (
          <span
            key={i}
            data-line={number}
            className={added ? "plus" : removed ? "minus" : hunk ? "hunk" : ""}
          >
            {line + "\n"}
          </span>
        );
      })}
    </pre>
  );
}
function CodeView({ content }: { content: string }) {
  if (content.length > 32000) {
    return <pre className="diff code-view">{content}</pre>;
  }
  return (
    <pre className="diff code-view">
      {content.split("\n").map((line, i) => (
        <span key={i} data-line={i + 1}>
          {line + "\n"}
        </span>
      ))}
    </pre>
  );
}

function normalizeLocalUrl(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return "";
  const candidate = /^https?:\/\//i.test(trimmed) ? trimmed : "http://" + trimmed;
  try {
    const u = new URL(candidate);
    if (
      u.protocol === "http:" &&
      ["localhost", "127.0.0.1", "[::1]"].includes(u.hostname) &&
      !(window.location.protocol === "http:" && u.port && u.port === window.location.port)
    ) {
      return u.href;
    }
  } catch {}
  return "";
}

export function Changes({
  files,
  run,
  demo,
  locked,
  close,
  revert,
  revertAll,
  openFiles = [],
  activeTab = "changes",
  browserTarget,
  onSelectTab,
  onCloseFile,
  onOpenFile,
  call,
  isGitProject = false,
}: {
  files: Change[];
  run: (s: string) => void;
  demo?: boolean;
  locked: boolean;
  close: () => void;
  revert: (path: string) => void;
  revertAll?: () => void;
  openFiles?: { path: string; label?: string; content: string; mediaUrl?: string; mediaKind?: "image" | "video" }[];
  activeTab?: string;
  browserTarget?: string;
  onSelectTab?: (tab: string) => void;
  onCloseFile?: (path: string) => void;
  onOpenFile?: (path: string) => void;
  call?: StudioCall;
  isGitProject?: boolean;
}) {
  const [path, pick] = useState("");
  const [fileViews, setFileViews] = useState<Record<string, "preview" | "source">>({});
  const [allowScripts, setAllowScripts] = useState<Record<string, boolean>>({});
  const [browserDraft, setBrowserDraft] = useState("http://localhost:3000");
  const [browserUrl, setBrowserUrl] = useState("");
  const [browserKey, setBrowserKey] = useState(0);
  const [browserErr, setBrowserErr] = useState("");
  const [confirmRevertAll, setConfirmRevertAll] = useState(false);
  useEffect(() => {
    if (!browserTarget) return;
    const safe = normalizeLocalUrl(browserTarget);
    if (!safe) return;
    setBrowserDraft(safe);
    setBrowserUrl(safe);
    setBrowserErr("");
    setBrowserKey((k) => k + 1);
  }, [browserTarget]);
  const [width, setWidth] = useState(() => {
    try {
      const saved = Number(localStorage.getItem("tria.changesWidth"));
      return Number.isFinite(saved) && saved >= 260 && saved <= 760 ? saved : 420;
    } catch {
      return 420;
    }
  });
  function startResize(e: React.PointerEvent) {
    e.preventDefault();
    const startX = e.clientX;
    const startW = width;
    let latest = width;
    const onMove = (ev: PointerEvent) => {
      latest = Math.min(760, Math.max(260, startW + (startX - ev.clientX)));
      setWidth(latest);
    };
    const onUp = () => {
      try {
        localStorage.setItem("tria.changesWidth", String(latest));
      } catch {}
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  }
  function resizeByKey(e: React.KeyboardEvent) {
    if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
    e.preventDefault();
    const delta = e.key === "ArrowLeft" ? 24 : -24;
    const next = Math.min(760, Math.max(260, width + delta));
    setWidth(next);
    try {
      localStorage.setItem("tria.changesWidth", String(next));
    } catch {}
  }
  const file = files.find((f) => f.path === path) || files[0];
  const openDoc = openFiles.find((f) => f.path === activeTab);
  const isBrowser = activeTab === "browser";
  const isGit = activeTab === "git" && isGitProject;
  const isDb = activeTab === "db" && Boolean(call);
  const isChanges = !openDoc && !isBrowser && !isGit && !isDb;
  const total = files.reduce(
    (r, f) => [r[0] + (f.added || 0), r[1] + (f.removed || 0)],
    [0, 0],
  );
  const isWebDoc = openDoc && /\.(html?|svg)$/i.test(openDoc.path);
  const isMdDoc = openDoc && /\.(md|markdown|mdx)$/i.test(openDoc.path);
  const fileView = openDoc ? fileViews[openDoc.path] || "preview" : "preview";

  function loadBrowser(e?: React.FormEvent) {
    e?.preventDefault();
    const safe = normalizeLocalUrl(browserDraft);
    if (!safe) {
      setBrowserErr("Enter a local dev URL (http://localhost:PORT or 127.0.0.1:PORT).");
      return;
    }
    setBrowserErr("");
    setBrowserUrl(safe);
    setBrowserKey((k) => k + 1);
  }

  return (
    <aside
      aria-label={isGit ? "Git & CI" : isBrowser ? "Browser" : openDoc ? openDoc.path : "Changes"}
      style={{ width, minWidth: 260, maxWidth: 760, position: "relative" }}
    >
      <div
        role="separator"
        tabIndex={0}
        aria-label="Resize right pane"
        aria-orientation="vertical"
        aria-valuenow={width}
        aria-valuemin={260}
        aria-valuemax={760}
        title="Drag or use arrow keys to resize"
        onPointerDown={startResize}
        onKeyDown={resizeByKey}
        style={{
          position: "absolute",
          left: -3,
          top: 0,
          bottom: 0,
          width: 6,
          cursor: "col-resize",
          zIndex: 10,
        }}
      />
      <header data-tauri-drag-region="" className="pane-header">
        <div
          className="pane-tabs"
          role="tablist"
          aria-label="Right pane tabs"
          onKeyDown={(e) => {
            if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
            const tabs = [...e.currentTarget.querySelectorAll<HTMLButtonElement>('[role="tab"]')];
            const idx = tabs.indexOf(document.activeElement as HTMLButtonElement);
            if (idx < 0 || tabs.length < 2) return;
            e.preventDefault();
            const next = tabs[(idx + (e.key === "ArrowRight" ? 1 : tabs.length - 1)) % tabs.length];
            next?.focus();
          }}
        >
          <button
            type="button"
            role="tab"
            aria-selected={isChanges}
            className={isChanges ? "selected" : ""}
            onClick={() => onSelectTab?.("changes")}
          >
            Changes {files.length > 0 && <small>{files.length}</small>}
          </button>
          {openFiles.map((doc) => {
            const active = activeTab === doc.path;
            return (
              <span
                key={doc.path}
                role="presentation"
                className={`pane-file-tab ${active ? "selected" : ""}`}
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={active}
                  title={doc.label || doc.path}
                  onClick={() => onSelectTab?.(doc.path)}
                >
                  {doc.label || doc.path.split(/[\\/]/).pop()}
                </button>
                <button
                  type="button"
                  className="pane-tab-close"
                  aria-label={`Close ${doc.label || doc.path}`}
                  onClick={() => onCloseFile?.(doc.path)}
                >
                  <X />
                </button>
              </span>
            );
          })}
          <button
            type="button"
            role="tab"
            aria-selected={isBrowser}
            className={isBrowser ? "selected" : ""}
            title="Local web preview"
            onClick={() => onSelectTab?.("browser")}
          >
            <Globe style={{ width: 12, height: 12 }} />
            Browser
          </button>
          {isGitProject && call && (
            <button
              type="button"
              role="tab"
              aria-selected={isGit}
              className={isGit ? "selected" : ""}
              title="Git branches, worktrees, PRs & CI"
              onClick={() => onSelectTab?.("git")}
            >
              <GitBranch style={{ width: 12, height: 12 }} />
              Git
            </button>
          )}
          {call && !demo && (
            <button
              type="button"
              role="tab"
              aria-selected={isDb}
              className={isDb ? "selected" : ""}
              title="Local DB schema, SQL & HTTP endpoint tester"
              onClick={() => onSelectTab?.("db")}
            >
              <Database style={{ width: 12, height: 12 }} />
              DB
            </button>
          )}
        </div>
        <button type="button" title="Hide pane" aria-label="Hide right pane" onClick={close}>
          <PanelRightClose />
        </button>
      </header>
      {isDb ? (
        <DbPane call={call!} onOpenFile={onOpenFile} />
      ) : isGit ? (
        <GitPane call={call!} locked={locked} run={run} />
      ) : isBrowser ? (
        <div className="pane-browser">
          <form className="browser-bar" onSubmit={loadBrowser}>
            <input
              aria-label="Local URL"
              placeholder="http://localhost:3000"
              value={browserDraft}
              onChange={(e) => setBrowserDraft(e.target.value)}
            />
            <button type="submit" className="studio-btn sm">
              Go
            </button>
            {browserUrl && (
              <button
                type="button"
                className="studio-btn sm"
                aria-label="Reload preview"
                title="Reload"
                onClick={() => setBrowserKey((k) => k + 1)}
              >
                <RefreshCw style={{ width: 12, height: 12 }} />
              </button>
            )}
          </form>
          {browserErr && <div className="red" style={{ fontSize: 11.5, padding: "4px 2px" }}>{browserErr}</div>}
          <div className="patch" style={{ flex: 1, overflow: "hidden", marginTop: 8 }}>
            {browserUrl ? (
              <iframe
                key={browserKey}
                src={browserUrl}
                title="Local app preview"
                sandbox="allow-scripts allow-forms allow-same-origin"
                style={{ width: "100%", height: "100%", border: 0, background: "#fff" }}
              />
            ) : (
              <div className="noChanges" style={{ height: "100%" }}>
                <Globe />
                <span style={{ fontSize: 12.5, textAlign: "center", padding: "0 16px" }}>
                  Enter a local dev server URL (e.g. http://localhost:3000) to preview React, Vite, or Next.js here.
                </span>
              </div>
            )}
          </div>
        </div>
      ) : openDoc ? (
        <div
          className="patch"
          style={{ padding: "10px 12px", overflow: "auto", flex: 1, display: "flex", flexDirection: "column" }}
        >
          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              gap: 8,
              fontSize: 11,
              opacity: 0.75,
              marginBottom: 8,
              flex: "none",
            }}
          >
            <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
              {openDoc.path}
            </span>
            {(isWebDoc || isMdDoc) && openDoc && (
              <div style={{ display: "flex", gap: 6, flex: "none" }}>
                {isWebDoc && fileView === "preview" && (
                  <button
                    type="button"
                    className="studio-btn sm"
                    style={{ width: "auto", padding: "2px 8px", fontSize: 11 }}
                    onClick={() =>
                      setAllowScripts((prev) => ({
                        ...prev,
                        [openDoc.path]: !prev[openDoc.path],
                      }))
                    }
                  >
                    {allowScripts[openDoc.path] ? "Scripts on" : "Run scripts"}
                  </button>
                )}
                <button
                  type="button"
                  className="studio-btn sm"
                  style={{ width: "auto", padding: "2px 8px", fontSize: 11 }}
                  onClick={() =>
                    setFileViews((prev) => ({
                      ...prev,
                      [openDoc.path]: fileView === "preview" ? "source" : "preview",
                    }))
                  }
                >
                  {fileView === "preview" ? "Source" : "Preview"}
                </button>
              </div>
            )}
          </div>
          {openDoc.mediaUrl ? (
            openDoc.mediaKind === "video" ? (
              <video
                controls
                playsInline
                src={openDoc.mediaUrl}
                style={{ width: "100%", maxHeight: "100%", borderRadius: 8, background: "#000" }}
              />
            ) : (
              <img
                src={openDoc.mediaUrl}
                alt={openDoc.path}
                style={{
                  maxWidth: "100%",
                  maxHeight: "100%",
                  objectFit: "contain",
                  borderRadius: 8,
                  display: "block",
                  margin: "0 auto",
                }}
              />
            )
          ) : isWebDoc && fileView === "preview" ? (
            <iframe
              title={openDoc.path}
              sandbox={allowScripts[openDoc.path] ? "allow-scripts" : ""}
              srcDoc={openDoc.content}
              style={{ width: "100%", flex: 1, minHeight: 320, border: 0, borderRadius: 6, background: "#fff" }}
            />
          ) : isMdDoc && fileView === "preview" ? (
            <MarkdownPreview text={openDoc.content} open={(p) => onOpenFile?.(p)} />
          ) : (
            <CodeView content={openDoc.content} />
          )}
        </div>
      ) : !file ? (
        <div className="noChanges">
          <Files />
          No changes in this chat
        </div>
      ) : (
        <>
          {(files.length > 10 || total[1] > 300 || total[0] + total[1] > 600) && (
            <div
              role="status"
              style={{
                margin: "6px 8px 0",
                padding: "5px 8px",
                borderRadius: 6,
                border: "1px solid rgba(245, 185, 107, 0.45)",
                background: "rgba(245, 185, 107, 0.1)",
                fontSize: 11,
              }}
            >
              Large change: {files.length} files
              {total[0] + total[1] > 0 ? `, +${total[0]} / −${total[1]}` : ""}. Review carefully before continuing.
            </div>
          )}
          {!demo && revertAll && files.length > 1 && (
            <div style={{ display: "flex", justifyContent: "flex-end", padding: "6px 8px 0", gap: 6 }}>
              {confirmRevertAll ? (
                <>
                  <button
                    type="button"
                    className="studio-btn sm"
                    disabled={locked}
                    onClick={() => {
                      setConfirmRevertAll(false);
                      revertAll();
                    }}
                  >
                    Confirm revert all ({files.length})
                  </button>
                  <button
                    type="button"
                    className="studio-btn sm"
                    onClick={() => setConfirmRevertAll(false)}
                  >
                    Cancel
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  className="studio-btn sm"
                  disabled={locked}
                  onClick={() => setConfirmRevertAll(true)}
                >
                  <RotateCcw style={{ width: 11, height: 11 }} />
                  Revert all
                </button>
              )}
            </div>
          )}
          <div className="fileList">
            {(() => {
              const groups = new Map<string, Change[]>();
              for (const f of files) {
                const key = f.task || "";
                if (!groups.has(key)) groups.set(key, []);
                groups.get(key)!.push(f);
              }
              const badge = (v?: Change["verify"]) =>
                v === "passed" ? (
                  <span className="green" title="Verified">✓</span>
                ) : v === "failed" ? (
                  <span className="red" title="Verification failed">✗</span>
                ) : v === "stale" ? (
                  <span title="Edited since last check">!</span>
                ) : null;
              return [...groups.entries()].map(([task, list]) => (
                <div key={task || "__default"}>
                  <div
                    style={{
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                      gap: 8,
                      padding: "4px 8px 2px",
                    }}
                  >
                    <small
                      style={{
                        opacity: 0.7,
                        whiteSpace: "nowrap",
                        overflow: "hidden",
                        textOverflow: "ellipsis",
                        minWidth: 0,
                      }}
                    >
                      {task || (groups.size > 1 ? "Changes" : "Latest changes")}
                    </small>
                    {!demo && (
                      <button
                        type="button"
                        className="studio-btn sm"
                        style={{
                          width: "auto",
                          flex: "0 0 auto",
                          padding: "2px 7px",
                          fontSize: 11,
                          lineHeight: 1.2,
                          height: "auto",
                          whiteSpace: "nowrap",
                          display: "inline-flex",
                          alignItems: "center",
                          gap: 4,
                        }}
                        title="Restore this checkpoint"
                        disabled={locked}
                        onClick={() => run("/restore")}
                      >
                        <Undo2 style={{ width: 11, height: 11 }} />
                        Undo
                      </button>
                    )}
                  </div>
                  {list.map((f) => (
                    <button
                      key={f.path}
                      title={f.path}
                      className={f === file ? "selected" : ""}
                      onClick={() => pick(f.path)}
                    >
                      <FileCode2 />
                      <span>{f.path.split(/[\\/]/).pop()}</span>
                      <i />
                      {!!f.secrets?.length && (
                        <span
                          className="red"
                          title={`Possible secret: ${f.secrets.map((s) => s.label).join(", ")}`}
                        >
                          ⚠
                        </span>
                      )}
                      {badge(f.verify)}
                      {f.added != null && (
                        <>
                          <span className="green">+{f.added}</span>
                          <span className="red">−{f.removed}</span>
                        </>
                      )}
                    </button>
                  ))}
                </div>
              ));
            })()}
          </div>
          <div className="patch" key={file.path}>
            <button
              className="filePath"
              disabled={demo}
              onClick={() => run("/open " + file.path)}
            >
              {file.path}
              <ArrowUpRight />
            </button>
            {!!file.secrets?.length && (
              <div
                role="alert"
                style={{
                  margin: "6px 10px",
                  padding: "6px 10px",
                  borderRadius: 6,
                  border: "1px solid rgba(255, 107, 107, 0.45)",
                  background: "rgba(255, 107, 107, 0.1)",
                  fontSize: 12,
                }}
              >
                <strong className="red">Possible secret detected</strong>
                {file.secrets.map((s, idx) => (
                  <div key={idx} style={{ opacity: 0.9 }}>
                    {s.label}: <code>{s.preview}</code>
                  </div>
                ))}
              </div>
            )}
            {(file.imageBefore || file.imageAfter) && (
              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: file.imageBefore && file.imageAfter ? "1fr 1fr" : "1fr",
                  gap: 8,
                  padding: "8px 10px",
                }}
              >
                {file.imageBefore && (
                  <div>
                    <small style={{ opacity: 0.7 }}>Before</small>
                    <img
                      src={file.imageBefore}
                      alt="Before"
                      style={{ width: "100%", borderRadius: 6, marginTop: 4 }}
                    />
                  </div>
                )}
                {file.imageAfter && (
                  <div>
                    <small style={{ opacity: 0.7 }}>After</small>
                    <img
                      src={file.imageAfter}
                      alt="After"
                      style={{ width: "100%", borderRadius: 6, marginTop: 4 }}
                    />
                  </div>
                )}
              </div>
            )}
            <Diff
              text={file.diff || "No uncommitted diff for this file."}
            />
          </div>
          {!demo && (
            <footer>
              <button
                title="Choose a turn and file to undo"
                disabled={locked}
                onClick={() => run("/undo")}
              >
                <Undo2 />
                Undo…
              </button>
              <button
                title="Review restoring this file to its initial state"
                className="restore"
                disabled={locked || !file.reversible}
                onClick={() => revert(file.path)}
              >
                <RotateCcw />
                Revert file…
              </button>
            </footer>
          )}
        </>
      )}
    </aside>
  );
}
