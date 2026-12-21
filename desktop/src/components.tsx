import { useEffect, useState, useRef } from "react";
import { X, ChevronRight, File, ArrowUpRight } from "lucide-react";
import type { Question, Step, Change } from "./state";
export function QuestionBox({
  q,
  answer,
}: {
  q: Question;
  answer: (v: string | number | null) => void;
}) {
  const [text, set] = useState(""),
    [index, select] = useState(0);
  const choices = (q.items || [])
    .map((name, i) => ({ name, i }))
    .filter(
      (x) => !q.searchable || x.name.toLowerCase().includes(text.toLowerCase()),
    );
  const box = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const el = box.current!;
    el.showModal();
    el.querySelector<HTMLElement>("input,textarea,strong")?.focus();
    return () => el.close();
  }, []);
  useEffect(() => {
    box.current
      ?.querySelector(".selected")
      ?.scrollIntoView({ block: "nearest" });
  }, [index]);
  function submit() {
    if (q.free) {
      if (text.trim()) answer(text);
    } else if (choices[index]) answer(choices[index].i);
  }
  return (
    <dialog
      ref={box}
      onCancel={(e) => {
        e.preventDefault();
        answer(null);
      }}
      onKeyDown={(e) => {
        if (
          !q.free &&
          choices.length &&
          ["ArrowUp", "ArrowDown"].includes(e.key)
        ) {
          e.preventDefault();
          if (e.target instanceof HTMLButtonElement)
            box.current?.querySelector<HTMLElement>("strong")?.focus();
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
      }}
    >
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
                select(0);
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
                {name}
              </button>
            ))}
          </div>
        </>
      )}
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
  return (
    <pre className="diff">
      {text.split("\n").map((line, i) => (
        <span
          key={i}
          className={
            line.startsWith("+") ? "plus" : line.startsWith("-") ? "minus" : ""
          }
        >
          {line + "\n"}
        </span>
      ))}
    </pre>
  );
}
export function Changes({
  files,
  run,
  demo,
}: {
  files: Change[];
  run: (s: string) => void;
  demo?: boolean;
}) {
  const [path, pick] = useState("");
  const file = files.find((f) => f.path === path) || files[0];
  return (
    <aside>
      <header>
        Changes <small>{files.length}</small>
      </header>
      {files.map((f) => (
        <button
          key={f.path}
          className={f === file ? "selected" : ""}
          onClick={() => pick(f.path)}
        >
          <File />
          {f.path}
          <i />
          {f.added != null && (
            <>
              <span className="green">+{f.added}</span>
              <span className="red">−{f.removed}</span>
            </>
          )}
        </button>
      ))}
      {file ? (
        <>
          <header>
            <button disabled={demo} onClick={() => run("/open " + file.path)}>
              {file.path}
              <ArrowUpRight />
            </button>
          </header>
          <Diff text={file.diff || "Only the path was saved for this file."} />
        </>
      ) : (
        <small>No changes in this chat</small>
      )}
      {!demo && (
        <footer>
          <button onClick={() => run("/changes")}>
            Review changes <ChevronRight />
          </button>
          <button onClick={() => run("/undo")}>Undo…</button>
        </footer>
      )}
    </aside>
  );
}
