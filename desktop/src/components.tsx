import { useEffect, useState, useRef } from "react";
import {
  X,
  Check,
  FileCode2,
  ArrowUpRight,
  PanelRightClose,
  Undo2,
  RotateCcw,
  Files,
} from "lucide-react";
import type { Question, Step, Change } from "./state";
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
      {q.details && <pre>{q.details}</pre>}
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
export function Activity({ steps = [] }: { steps?: Step[] }) {
  if (!steps.length) return null;
  const last = steps.at(-1)!;
  return (
    <details>
      <summary>
        {last.title} {last.detail} · {steps.length}{" "}
        {steps.length === 1 ? "action" : "actions"}
      </summary>
      {steps.map((x, i) => (
        <div key={i}>
          {x.title} {x.detail}
          {x.lines && <Diff text={x.lines.join("\n")} />}
        </div>
      ))}
    </details>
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
export function Changes({
  files,
  run,
  demo,
  locked,
  close,
  revert,
}: {
  files: Change[];
  run: (s: string) => void;
  demo?: boolean;
  locked: boolean;
  close: () => void;
  revert: (path: string) => void;
}) {
  const [path, pick] = useState("");
  const file = files.find((f) => f.path === path) || files[0];
  const total = files.reduce(
    (r, f) => [r[0] + (f.added || 0), r[1] + (f.removed || 0)],
    [0, 0],
  );
  return (
    <aside aria-label="Changes">
      <header data-tauri-drag-region="">
        <strong>Changes</strong>
        <small>{files.length}</small>
        <i />
        {!!files.length && (
          <>
            <span className="green">+{total[0]}</span>
            <span className="red">−{total[1]}</span>
          </>
        )}
        <button title="Hide changes" onClick={close}>
          <PanelRightClose />
        </button>
      </header>
      {!file ? (
        <div className="noChanges">
          <Files />
          No changes in this chat
        </div>
      ) : (
        <>
          <div className="fileList">
            {files.map((f) => (
              <button
                key={f.path}
                title={f.path}
                className={f === file ? "selected" : ""}
                onClick={() => pick(f.path)}
              >
                <FileCode2 />
                <span>{f.path.split(/[\\/]/).pop()}</span>
                <i />
                {f.added != null && (
                  <>
                    <span className="green">+{f.added}</span>
                    <span className="red">−{f.removed}</span>
                  </>
                )}
              </button>
            ))}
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
