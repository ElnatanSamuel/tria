import { Message as Answer } from "./Message";
import { useCallback, useEffect, useState, useRef } from "react";
import { createRoot } from "react-dom/client";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { Channel, invoke } from "@tauri-apps/api/core";
import {
  MessageSquare,
  Search,
  Layers,
  Users,
  FolderOpen,
  Folder,
  Settings,
  PanelLeft,
  PanelRight,
  ArrowLeft,
  ArrowRight,
  Plus,
  Play,
  ChevronDown,
  Shield,
  Mic,
  ArrowUp,
  Square,
  X,
  LoaderCircle,
} from "lucide-react";
import {
  commands,
  settingsCommands,
  slashMatches,
} from "../../src/core/commands.mjs";
import { empty, sample, type Message, type State } from "./state";
import { Activity, QuestionBox, Changes } from "./components";
import logo from "./logo.svg";
import mountain from "./mountain.png";
import "./style.css";

const catalog: Record<string, string> = { ...commands, ...settingsCommands };
const mod = navigator.platform.includes("Mac") ? "⌘" : "Ctrl+";
const demoTask = "Add Google sign-in without breaking email login.";
function App() {
  const [s, set] = useState<State>(empty),
    [text, edit] = useState(""),
    [error, warn] = useState(""),
    [loading, load] = useState(false);
  const [projectExpanded, expandProject] = useState(true);
  const [left, sidebar] = useState(true),
    [right, panel] = useState(true),
    [idx, select] = useState(0),
    [hide, dismiss] = useState(false);
  const input = useRef<HTMLTextAreaElement>(null),
    scroll = useRef<HTMLDivElement>(null),
    channel = useRef<Channel<Message> | null>(null),
    follow = useRef(true);
  const working = !!(s.log.length || s.busy || s.demo || s.live);
  const choices = hide || s.demo ? [] : slashMatches(text, catalog, s.extras);
  const title =
    s.sessions[s.current] ||
    s.log.find((e) => e.title === "You")?.body ||
    "New chat";
  function post(message: object) {
    return invoke("request", { message }).catch((e) => warn(String(e)));
  }
  const openFile = useCallback((path: string) => {
    void post({ type: "file", path });
  }, []);
  async function open(
    target: "folder" | "demo" | "chat" = "folder",
    then = "",
    clearDraft = false,
  ) {
    if (loading || s.busy) return;
    load(true);
    warn("");
    const stream = new Channel<Message>(),
      old = channel.current;
    let first = true;
    stream.onmessage = (e) => {
      if (channel.current !== stream) return;
      if (e.type === "close") {
        void getCurrentWindow().close();
        return;
      }
      if (e.type === "toggleFiles") {
        panel((r) => !r);
        return;
      }
      if (e.type === "offline") {
        load(false);
        set(empty);
        warn("Project closed. Open a folder to reconnect.");
        return;
      }
      if (e.type === "error") {
        warn(e.text);
        return;
      }
      if (e.type === "draft") {
        edit((t) =>
          e.text.startsWith("/") ? e.text : t ? t + " " + e.text : e.text,
        );
        input.current?.focus();
        return;
      }
      if (e.type === "progress") set((prev) => ({ ...prev, ...e }));
      else if (e.type === "state") set(e);
      else set((prev) => sample(prev, e));
      if (first) {
        load(false);
        first = false;
        if (clearDraft || target === "demo") edit("");
        expandProject(true);
        follow.current = true;
        if (then) void post({ type: "send", text: then });
        input.current?.focus();
      }
    };
    channel.current = stream;
    try {
      if (!(await invoke("open_project", { target, events: stream }))) {
        channel.current = old;
        load(false);
      }
    } catch (e) {
      channel.current = old;
      warn(String(e));
      load(false);
    }
  }
  function run(line: string, clearDraft = false) {
    if (loading) return;
    if (!s.name || (s.demo && line !== "/new")) {
      void open("chat", line, clearDraft);
      return;
    }
    if (s.demo) {
      void post({ type: "new" });
      return;
    }
    follow.current = true;
    void post({ type: "send", text: line });
  }
  function send(value = text) {
    if (!value.trim() || loading) return;
    if (s.demo) {
      set({
        ...s,
        busy: "Planning",
        log: [...s.log, { title: "You", body: demoTask }],
      });
      void post({
        type: "start",
        agent: "demo",
        mode: "manual",
        model: "",
        workflow: true,
        text: demoTask,
      });
    } else run(value, true);
    if (s.name) edit("");
    select(0);
    dismiss(false);
  }
  function fresh() {
    edit("");
    if (s.name && !s.busy) run("/new");
    input.current?.focus();
  }
  function voice() {
    if (!s.name) run("/transcribe");
    else void post({ type: "voice" });
  }
  useEffect(() => {
    function keys(e: KeyboardEvent) {
      if (s.question || loading) return;
      if (
        !e.defaultPrevented &&
        e.shiftKey &&
        e.key === "Tab" &&
        s.name &&
        !s.demo
      ) {
        e.preventDefault();
        void post({ type: "cycle" });
      }
      if (!e.metaKey && !e.ctrlKey) return;
      const k = e.key.toLowerCase();
      if (!["n", "o", "k", ",", "r"].includes(k)) return;
      e.preventDefault();
      if (k === "n" && !s.busy) fresh();
      if (k === "o") void open();
      if (k === "k") run("/resume");
      if (k === ",") run("/settings");
      if (k === "r" && !s.demo) voice();
    }
    window.addEventListener("keydown", keys);
    return () => window.removeEventListener("keydown", keys);
  });
  useEffect(() => {
    const el = scroll.current;
    if (el && follow.current) el.scrollTop = el.scrollHeight;
  }, [s]);
  useEffect(() => {
    if (!s.question) input.current?.focus();
  }, [s.question?.id, working]);
  useEffect(() => {
    document
      .querySelector(".matches .selected")
      ?.scrollIntoView({ block: "nearest" });
  }, [idx]);
  useEffect(() => {
    const el = input.current;
    if (el) {
      el.style.height = "auto";
      el.style.height = Math.min(180, Math.max(48, el.scrollHeight)) + "px";
    }
  }, [text, working]);
  const toggle = (
    <button title="Changes panel" onClick={() => panel(!right)}>
      <PanelRight />
    </button>
  );
  const composer = (
    <div className="composer">
      {choices.length > 0 && (
        <div className="matches">
          {choices.map((key, n) => (
            <button
              className={idx === n ? "selected" : ""}
              key={key}
              onClick={() => send("/" + key)}
            >
              /{key} <small>{catalog[key] || "Custom command"}</small>
            </button>
          ))}
        </div>
      )}
      {s.files.map((f, i) => (
        <button key={i} onClick={() => post({ type: "remove", index: i })}>
          {f}
          <X />
        </button>
      ))}
      {s.voiceStatus && (
        <div className="green">
          {s.voiceStatus}{" "}
          {s.voiceFrame?.levels
            .map((x) => "▁▂▃▄▅▆▇█"[Math.round(x * 7)])
            .join("")}{" "}
          {s.voiceFrame?.partial}
        </div>
      )}
      <textarea
        onPaste={(e) => {
          if (
            s.name &&
            Array.from(e.clipboardData.files).some((f) =>
              f.type.startsWith("image/"),
            )
          ) {
            e.preventDefault();
            void post({ type: "paste" });
          }
        }}
        ref={input}
        disabled={s.demo || loading}
        value={text}
        placeholder={
          s.demo
            ? "Demo · temporary project"
            : working
              ? "Ask a follow-up…"
              : "Ask Tria anything…"
        }
        onChange={(e) => {
          edit(e.target.value);
          select(0);
          dismiss(false);
        }}
        onKeyDown={(e) => {
          if (e.nativeEvent.isComposing) return;
          if (e.key === "Escape") {
            if (choices.length) dismiss(true);
            else if (s.busy) void post({ type: "stop" });
          }
          if (
            !e.shiftKey &&
            choices.length &&
            ["ArrowDown", "ArrowUp", "Tab"].includes(e.key)
          ) {
            e.preventDefault();
            if (e.key === "Tab") edit("/" + choices[idx] + " ");
            else
              select(
                (idx + (e.key === "ArrowUp" ? -1 : 1) + choices.length) %
                  choices.length,
              );
          }
          if (e.key === "Enter" && !e.shiftKey) {
            e.preventDefault();
            send(choices[idx] ? "/" + choices[idx] : text);
          }
        }}
      />
      <footer>
        {s.demo ? (
          <button disabled={!!s.busy} onClick={() => send(demoTask)}>
            <Play />
            Run demo
          </button>
        ) : (
          <>
            <button title="Attachments" onClick={() => run("/attach")}>
              <Plus />
            </button>
            <b />
            <button disabled={!!s.busy} onClick={() => run("/mode")}>
              <Shield />
              {s.mode}
              <ChevronDown />
            </button>
            <i />
            <button title="Switch CLI" onClick={() => run("/agent")}>
              {s.agent || "Choose CLI"}
            </button>
            <button title="Choose model" onClick={() => run("/models")}>
              · {s.model || "Default"} <ChevronDown />
            </button>
            {s.name && (
              <button title="Reasoning effort" onClick={() => run("/effort")}>
                {s.effort || "Effort"}
              </button>
            )}
            <button title="Dictate" onClick={voice}>
              <Mic />
            </button>
          </>
        )}
        {s.busy && (
          <button
            className="primary round"
            title="Stop"
            onClick={() => post({ type: "stop" })}
          >
            <Square fill="currentColor" />
          </button>
        )}
        {!s.demo && (!s.busy || text) && (
          <button
            className="round primary"
            disabled={!text.trim() || loading}
            title={s.busy ? "Queue" : "Send"}
            onClick={() => send()}
          >
            <ArrowUp />
          </button>
        )}
      </footer>
    </div>
  );
  return (
    <>
      <nav className={left ? "" : "rail"} aria-label="Navigation">
        <header data-tauri-drag-region="" />
        <h2>
          <img src={logo} alt="Tria" />
          {left && "Tria"}
        </h2>
        <button
          className="collapse"
          title={left ? "Collapse sidebar" : "Expand sidebar"}
          aria-expanded={left}
          onClick={() => sidebar(!left)}
        >
          <PanelLeft />
        </button>
        <button title="New chat" disabled={!!s.busy} onClick={fresh}>
          <MessageSquare />
          {left && (
            <>
              New chat
              <i />
              {mod}N
            </>
          )}
        </button>
        <button title="Search" onClick={() => run("/resume")}>
          <Search />
          {left && (
            <>
              Search
              <i />
              {mod}K
            </>
          )}
        </button>
        <button title="Workflows" onClick={() => run("/workflow")}>
          <Layers />
          {left && "Workflows"}
        </button>
        <button title="Agents" onClick={() => run("/agents")}>
          <Users />
          {left && "Agents"}
        </button>
        {left ? (
          <>
            <header>
              Projects
              <i />
              <button
                title="Open project"
                disabled={!!s.busy}
                onClick={() => open()}
              >
                <Plus />
              </button>
            </header>
            {s.name ? (
              <>
                <button
                  aria-expanded={projectExpanded}
                  onClick={() => expandProject(!projectExpanded)}
                >
                  <Folder />
                  <span>{s.name}</span>
                  <i />
                  <ChevronDown
                    style={{
                      transform: projectExpanded ? "" : "rotate(-90deg)",
                    }}
                  />
                </button>
                <section hidden={!projectExpanded}>
                  {s.demo ? (
                    <button className="selected">Sample workflow</button>
                  ) : (
                    s.sessions.map((name, i) => (
                      <button
                        disabled={!!s.busy}
                        key={i}
                        className={i === s.current ? "selected" : ""}
                        onClick={() => {
                          follow.current = true;
                          void post({ type: "resume", index: i });
                        }}
                      >
                        <MessageSquare />
                        <span>{name}</span>
                      </button>
                    ))
                  )}
                </section>
              </>
            ) : (
              <button onClick={() => open()}>
                <FolderOpen />
                Open folder
              </button>
            )}
          </>
        ) : (
          <button
            title="Open folder"
            disabled={!!s.busy}
            onClick={() => open()}
          >
            <FolderOpen />
          </button>
        )}
        <i />
        <button title="Settings" onClick={() => run("/settings")}>
          <Settings />
          {left && "Settings"}
        </button>
      </nav>
      <main>
        <header
          data-tauri-drag-region=""
          style={{ paddingLeft: left ? 16 : 32 }}
        >
          <button
            disabled={
              !s.sessions.length ||
              !!s.busy ||
              s.current + 1 >= s.sessions.length
            }
            title="Older chat"
            onClick={() => post({ type: "resume", index: s.current + 1 })}
          >
            <ArrowLeft />
          </button>
          <button
            disabled={s.current < 1 || !!s.busy}
            title="Newer chat"
            onClick={() => post({ type: "resume", index: s.current - 1 })}
          >
            <ArrowRight />
          </button>
          <span>
            {s.name && s.name + "　/　"}
            {title}
          </span>
          <i />
          {working && s.name && !s.demo && (
            <button onClick={() => run("/usage")}>Usage</button>
          )}
          {toggle}
        </header>
        {error && (
          <button className="red" onClick={() => warn("")}>
            {error}
            <X />
          </button>
        )}
        {loading && <small>Opening project…</small>}
        {!working ? (
          <div className="welcome">
            <img className="mountain" src={mountain} />
            <h1>
              <img src={logo} />
              What are you working on?
            </h1>
            {composer}
            <button disabled={loading} onClick={() => open()}>
              <Folder />
              {s.name || "Choose project"}
              <ChevronDown />
            </button>
            <footer>
              <button disabled={loading} onClick={() => open()}>
                Open folder　{mod}O
              </button>
              <button disabled={loading} onClick={() => open("demo")}>
                <Play />
                Try demo
              </button>
            </footer>
          </div>
        ) : (
          <>
            <div
              className="chat"
              ref={scroll}
              onScroll={(e) => {
                const el = e.currentTarget;
                follow.current =
                  el.scrollHeight - el.scrollTop - el.clientHeight < 70;
              }}
            >
              {s.demo && !s.log.length && (
                <article>
                  Try the plan, edit and review workflow in a temporary folder.
                  No AI credits are used.
                </article>
              )}
              {s.log.map((e, i) =>
                e.title === "You" ? (
                  <p key={i}>
                    {e.body}
                    {e.attachments?.map((f) => (
                      <button
                        className="link"
                        key={f}
                        onClick={() => openFile(f)}
                      >
                        {f.split(/[\\/]/).pop()}
                      </button>
                    ))}
                  </p>
                ) : (
                  <article key={i}>
                    <img src={logo} />
                    <small>{e.title}</small>
                    <Activity steps={e.steps} />
                    {e.rich ? (
                      <Answer text={e.body} open={openFile} />
                    ) : (
                      <div className="body">{e.body}</div>
                    )}
                    <small>{e.summary}</small>
                  </article>
                ),
              )}
              {s.busy && (
                <article>
                  <LoaderCircle className="spin" />
                  {s.busy}
                  <Activity steps={s.liveSteps} />
                  <div className="body">{s.live}</div>
                </article>
              )}
            </div>
            <section className="bottom">
              {!!s.jobs && (
                <button onClick={() => run("/tasks")}>
                  {s.jobs} background {s.jobs === 1 ? "task" : "tasks"}
                </button>
              )}
              {!!s.queued && (
                <button onClick={() => run("/queue")}>{s.queued} queued</button>
              )}
              {composer}
            </section>
          </>
        )}
      </main>
      {working && right && (
        <Changes files={s.changes} run={run} demo={s.demo} />
      )}
      {s.question && (
        <QuestionBox
          key={s.question.id}
          q={s.question}
          answer={(value) => {
            const id = s.question!.id;
            if (s.demo) set({ ...s, question: null });
            void post(
              s.demo && value === null
                ? { type: "stop" }
                : { type: "answer", id, value },
            );
          }}
        />
      )}
    </>
  );
}
createRoot(document.getElementById("root")!).render(<App />);
