import {Setup,Recording,Attachment} from "./ComposerExtras";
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
  ArrowDown,
  Plus,
  Play,
  ChevronDown,
  Shield,
  Mic,
  ArrowUp,
  Square,
  X,
  LoaderCircle,
  AlertCircle,
} from "lucide-react";
import {
  commands,
  settingsCommands,
  slashMatches,
} from "../../src/core/commands.mjs";
import { empty, sample, type Message, type State } from "./state";
import { Activity, QuestionBox, Changes } from "./components";
import { WorkflowStudio } from "./WorkflowStudio";
import { AgentsStudio } from "./AgentsStudio";
import {useProviderAccounts} from "./ProviderAccounts";
import { SettingsStudio } from "./SettingsStudio";
import { getLowLimitWarning, writeStoredLimit } from "./SettingsPanels";
import { SidebarSections, type SavedProject } from "./SidebarSections";
import type { StudioSnapshot } from "./studioTypes";
import logo from "./logo.svg";
import mountain from "./mountain.png";
import "./style.css";
import "./studio.css";

const catalog: Record<string, string> = { ...commands, ...settingsCommands, tools:"Browse chat commands",usage:"View token usage and budget",settings:"Open desktop settings" };
const mod = navigator.platform.includes("Mac") ? "⌘" : "Ctrl+";
const demoTask = "Add Google sign-in without breaking email login.";
const PROJECTS_KEY = "tria.projects";
const LAST_TARGET_KEY = "tria.lastTarget";
const SESSION_CACHE_KEY = "tria.sessionsCache";
const META_CACHE_KEY = "tria.sessionMetaCache";
function readSavedProjects(): SavedProject[] {
  try {
    const list = JSON.parse(localStorage.getItem(PROJECTS_KEY) || "[]");
    return Array.isArray(list)
      ? list.filter((p) => p && typeof p.name === "string" && typeof p.path === "string" && p.path)
      : [];
  } catch {
    return [];
  }
}
function readSessionCache(): Record<string, string[]> {
  try {
    const raw = JSON.parse(localStorage.getItem(SESSION_CACHE_KEY) || "{}");
    return raw && typeof raw === "object" ? raw : {};
  } catch {
    return {};
  }
}
function readMetaCache(): Record<string, { a: string; model: string }[]> {
  try {
    const raw = JSON.parse(localStorage.getItem(META_CACHE_KEY) || "{}");
    return raw && typeof raw === "object" ? raw : {};
  } catch {
    return {};
  }
}
const entryTitle = (e: State["log"][number]) =>
  e.rich
    ? e.title
        .replace(
          /(?:\s*·\s*)?(?:Claude Code|Custom Gateway|Codex|Antigravity|Gemini|agy|claude|codex|gemini|free)\s+\/\s+.*$/,
          "",
        )
        .trim()
    : e.title;
function App() {
  const [s, set] = useState<State>(empty),
    [text, edit] = useState(""),
    [error, warn] = useState(""),
    [loading, load] = useState(false);
  const [projectExpanded, expandProject] = useState(true);
  const [sessionCache, setSessionCache] =
    useState<Record<string, string[]>>(readSessionCache);
  const [sessionMetaCache, setSessionMetaCache] =
    useState<Record<string, { a: string; model: string }[]>>(readMetaCache);
  const [left, sidebar] = useState(true),
    [right, panel] = useState(true),
    [idx, select] = useState(0),
    [hide, dismiss] = useState(false),
    [showJump, setShowJump] = useState(false),
    [studio, setStudio] = useState<StudioSnapshot | null>(null),
    [modal, setModal] = useState<"workflows" | "agents" | "settings" | "search" | null>(null),
    [settingsTab, setSettingsTab] = useState<"general" | "usage" | "providers" | "context">("general"),
    [searchText, setSearchText] = useState("");
  const input = useRef<HTMLTextAreaElement>(null),
    scroll = useRef<HTMLDivElement>(null),
    channel = useRef<Channel<Message> | null>(null),
    follow = useRef(true),
    studioSeq = useRef(0),
    studioWaiters = useRef(
      new Map<number, { resolve: (v: unknown) => void; reject: (e: Error) => void }>(),
    );
  const working = !!(
    s.log.length ||
    (s.busy && s.busy !== "Reading models") ||
    s.demo ||
    s.live
  );
  const choices = hide || s.demo ? [] : text === "/" ?
    [...new Set([...slashMatches(text,catalog,s.extras),...Object.keys(settingsCommands),...Object.keys(catalog),...s.extras])] :
    slashMatches(text, catalog, s.extras);
  const title =
    s.sessions[s.current] ||
    s.log.find((e) => e.title === "You")?.body ||
    "New chat";
  function post(message: object) {
    return invoke("request", { message }).catch((e) => warn(String(e)));
  }
  const studioCall = useCallback(
    <T = unknown,>(action: string, payload: Record<string, unknown> = {}) =>
      new Promise<T>((resolve, reject) => {
        const id = ++studioSeq.current;
        // Switching workspaces can close the worker during the initial probe.
        const timer = action === "auth.status" ? window.setTimeout(()=>{
          if(studioWaiters.current.delete(id))reject(new Error("Account check timed out"));
        },25000) : undefined;
        studioWaiters.current.set(id, {
          resolve: value=>{window.clearTimeout(timer);resolve(value as T);},
          reject: error=>{window.clearTimeout(timer);reject(error);},
        });
        invoke("request", {
          message: { type: "studio", id, action, ...payload },
        }).catch((e) => {
          window.clearTimeout(timer);
          studioWaiters.current.delete(id);
          reject(e instanceof Error ? e : new Error(String(e)));
        });
      }),
    [],
  );
  const accounts=useProviderAccounts(studioCall,!!studio && !s.demo);
  const [setupDone,finishSetup]=useState(()=>localStorage.getItem("tria.setup")==="done");
  const [uploading,setUploading]=useState(false);
  const [projects, setProjects] = useState<SavedProject[]>(readSavedProjects);
  const [sidebarLoaded, setSidebarLoaded] = useState(false);
  const setup=!!studio?.settings.firstRun&&!setupDone&&!s.demo&&!loading&&!!studio.available.length&&!modal;
  useEffect(() => {
    let active = true;
    invoke<{
      projects?: SavedProject[];
      lastTarget?: string;
      sessionCache?: Record<string, string[]>;
      sessionMetaCache?: Record<string, { a: string; model: string }[]>;
    }>("load_sidebar")
      .then((disk) => {
        if (!active) return;
        const projs =
          Array.isArray(disk?.projects) && disk.projects.length
            ? disk.projects.filter(
                (p) => p && typeof p.name === "string" && typeof p.path === "string" && p.path,
              )
            : readSavedProjects();
        const cache =
          disk?.sessionCache && typeof disk.sessionCache === "object"
            ? { ...readSessionCache(), ...disk.sessionCache }
            : readSessionCache();
        const meta =
          disk?.sessionMetaCache && typeof disk.sessionMetaCache === "object"
            ? { ...readMetaCache(), ...disk.sessionMetaCache }
            : readMetaCache();
        setProjects(projs);
        setSessionCache(cache);
        setSessionMetaCache(meta);
        try {
          localStorage.setItem(PROJECTS_KEY, JSON.stringify(projs));
          localStorage.setItem(SESSION_CACHE_KEY, JSON.stringify(cache));
          localStorage.setItem(META_CACHE_KEY, JSON.stringify(meta));
        } catch {}
        const saved =
          typeof disk?.lastTarget === "string"
            ? disk.lastTarget
            : localStorage.getItem(LAST_TARGET_KEY);
        setSidebarLoaded(true);
        if (saved && saved !== "chat" && projs.some((p) => p.path === saved)) {
          void open("path", "", false, saved);
        } else {
          void open("chat");
        }
      })
      .catch(() => {
        if (!active) return;
        setSidebarLoaded(true);
        const saved = localStorage.getItem(LAST_TARGET_KEY);
        const known = saved && readSavedProjects().some((p) => p.path === saved);
        if (known) void open("path", "", false, saved);
        else void open("chat");
      });
    return () => {
      active = false;
    };
  }, []);
  useEffect(() => {
    if (!sidebarLoaded) return;
    const lastTarget = s.local
      ? "chat"
      : s.path && !s.demo
        ? s.path
        : localStorage.getItem(LAST_TARGET_KEY) || "chat";
    void invoke("save_sidebar", {
      data: { projects, lastTarget, sessionCache, sessionMetaCache },
    }).catch(() => {});
  }, [sidebarLoaded, projects, sessionCache, sessionMetaCache, s.local, s.path, s.demo]);
  useEffect(() => {
    if (s.demo || !s.name) return;
    const cacheKey = s.local ? "chat" : s.path;
    if (cacheKey) {
      setSessionCache((prev) => {
        const cur = prev[cacheKey];
        if (
          cur &&
          cur.length === s.sessions.length &&
          cur.every((x, i) => x === s.sessions[i])
        )
          return prev;
        const next = { ...prev, [cacheKey]: s.sessions };
        try {
          localStorage.setItem(SESSION_CACHE_KEY, JSON.stringify(next));
        } catch {}
        return next;
      });
      if (s.sessionMeta) {
        setSessionMetaCache((prev) => {
          const next = { ...prev, [cacheKey]: s.sessionMeta! };
          try {
            localStorage.setItem(META_CACHE_KEY, JSON.stringify(next));
          } catch {}
          return next;
        });
      }
    }
    if (s.local) {
      try {
        localStorage.setItem(LAST_TARGET_KEY, "chat");
      } catch {}
      return;
    }
    if (s.path) {
      try {
        localStorage.setItem(LAST_TARGET_KEY, s.path);
      } catch {}
      setProjects((prev) => {
        if (prev.some((p) => p.path === s.path)) return prev;
        const next = [...prev, { name: s.name, path: s.path! }];
        try {
          localStorage.setItem(PROJECTS_KEY, JSON.stringify(next));
        } catch {}
        return next;
      });
    }
  }, [s.demo, s.local, s.name, s.path, s.sessions]);
  const [limitTick, setLimitTick] = useState(0);
  useEffect(() => {
    const bump = () => setLimitTick((n) => n + 1);
    window.addEventListener("tria:limits", bump);
    window.addEventListener("storage", bump);
    return () => {
      window.removeEventListener("tria:limits", bump);
      window.removeEventListener("storage", bump);
    };
  }, []);
  useEffect(()=>{
    if(!studio||s.demo||!s.name)return;
    const agent=studio.settings.agent;
    if(!studio.available.includes(agent))return;
    void studioCall("models",{agent}).catch(()=>{});
    void studioCall("efforts",{agent,model:studio.settings.model}).catch(()=>{});
  },[s.demo,s.name,studio?.settings.agent,studio?.settings.model,studio?.available.join(",")]);
  useEffect(() => {
    if (!studio || s.demo || !s.name || s.busy) return;
    const live = studio.available.filter((id) => ["codex", "agy"].includes(id));
    if (!live.length) return;
    let alive = true;
    for (const id of live) {
      studioCall<{ name: string; rows: { label: string; pct: number; reset: string }[] }[]>(
        "usage.limits",
        { provider: id },
      )
        .then((data) => {
          if (alive) writeStoredLimit(id, data.length ? data : "No limits reported.");
        })
        .catch(() => {});
    }
    return () => {
      alive = false;
    };
  }, [s.demo, s.name, s.busy, studio?.available.join(",")]);
  async function upload(image?:File){
    if(uploading||loading||s.busy)return;
    setUploading(true);warn("");
    try{
      if(image){
        if(image.size>20*1024**2)throw Error("Choose an image up to 20 MiB.");
        const data=await new Promise<string>((resolve,reject)=>{
          const reader=new FileReader();reader.onload=()=>resolve(String(reader.result));reader.onerror=()=>reject(Error("Could not read the image."));reader.readAsDataURL(image);
        });
        await studioCall("attachments.add",{image:data});
      }else{
        const paths=await invoke<string[]>("choose_attachments");
        if(paths.length)await studioCall("attachments.add",{paths});
      }
    }catch(e){warn(String(e))}
    finally{setUploading(false);input.current?.focus()}
  }
  const openFile = useCallback((path: string) => {
    void post({ type: "file", path });
  }, []);
  async function open(
    target: "folder" | "demo" | "chat" | "path" = "folder",
    then = "",
    clearDraft = false,
    folderPath?: string,
    resumeIndex?: number,
  ) {
    if (loading) return;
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
        setStudio(null);
        setModal(null);
        for (const w of studioWaiters.current.values())
          w.reject(new Error("Project closed"));
        studioWaiters.current.clear();
        warn("Project closed. Open a folder to reconnect.");
        return;
      }
      if (e.type === "projectPath" && e.path) {
        const proj = { name: e.name || e.path.split(/[\\/]/).pop() || e.path, path: e.path };
        try {
          localStorage.setItem(LAST_TARGET_KEY, proj.path);
        } catch {}
        setProjects((prev) => {
          if (prev.some((p) => p.path === proj.path)) return prev;
          const next = [...prev, proj];
          try {
            localStorage.setItem(PROJECTS_KEY, JSON.stringify(next));
          } catch {}
          return next;
        });
        return;
      }
      if (e.type === "studio") {
        setStudio(e.data as StudioSnapshot);
        return;
      }
      if (e.type === "studioResult") {
        const waiter = studioWaiters.current.get(e.id);
        if (waiter) {
          studioWaiters.current.delete(e.id);
          if (e.ok) waiter.resolve(e.data);
          else waiter.reject(new Error(e.error || "Request failed"));
        }
        return;
      }
      if (e.type === "error" || (e.type === "notice" && target !== "demo")) {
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
        else if (typeof resumeIndex === "number" && resumeIndex >= 0)
          void post({ type: "resume", index: resumeIndex });
        input.current?.focus();
      }
    };
    channel.current = stream;
    try {
      if (!(await invoke("open_project", { target, ...(folderPath ? { path: folderPath } : {}), events: stream }))) {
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
    const command=line.trim();
    if (["/usage","/usage local","/budget"].includes(command)) return openModal("settings","usage");
    if (command==="/tools") {
      edit("/");select(slashMatches("/",catalog,s.extras).length);dismiss(false);input.current?.focus();return;
    }
    if(command==="/improve")return openModal("settings","context");
    if(command==="/settings"||command==="/auth")return openModal("settings",command==="/auth"?"providers":"general");
    if(command==="/agents")return openModal("agents");
    if(command==="/workflow"||command==="/workflows")return openModal("workflows");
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
    if (!value.trim() || loading||uploading) return;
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
    if (value.trim()==="/tools") return;
    if (s.name || ["/settings","/improve","/auth","/usage","/budget","/usage local","/workflow","/workflows","/agents"].includes(value.trim())) edit("");
    select(0);
    dismiss(false);
  }
  function fresh() {
    edit("");
    warn("");
    dismiss(false);
    select(0);
    if (s.demo) void open("chat");
    else if (s.name && !s.busy) run("/new");
    input.current?.focus();
  }
  function voice() {
    if (!s.name) run("/transcribe");
    else void post({ type: "voice" });
  }
  function openModal(
    target: "workflows" | "agents" | "settings" | "search",
    tab: "general" | "usage" | "providers" | "context" = "general",
  ) {
    if (target === "search") setSearchText("");
    if (target === "settings") setSettingsTab(tab);
    setModal(target);
    if (!s.name || s.demo) {
      if (!loading) void open("chat");
      return;
    }
    if (tab==="usage" && studio) return;
    void studioCall("refresh").catch(() => {});
  }
  function runFromStudio(cmd: string) {
    if (cmd.endsWith(" ")) {
      edit(cmd);
      setTimeout(() => input.current?.focus(), 0);
      return;
    }
    run(cmd);
  }
  useEffect(() => {
    function keys(e: KeyboardEvent) {
      if (s.question||setup||document.querySelector("dialog[open]")) return;
      if(s.voiceStatus&&e.key==="Escape"){e.preventDefault();void post({type:"voiceCancel"});return}
      if (modal) {
        if (e.key === "Escape") {
          e.preventDefault();
          setModal(null);
        } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === ",") {
          e.preventDefault();
          setModal((m) => (m === "settings" ? null : "settings"));
        }
        return;
      }
      if (loading) return;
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
      if (k === "k") openModal("search");
      if (k === ",") openModal("settings");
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
    if (!s.question&&!setup&&!modal&&!loading&&!s.voiceStatus&&!s.demo) input.current?.focus({preventScroll:true});
  }, [s.question?.id,setup,modal,loading,!!s.voiceStatus,s.demo]);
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
    <button
      aria-expanded={right}
      title="Show changes"
      onClick={() => panel(!right)}
    >
      <PanelRight />
    </button>
  );
  const activeAgent = s.agent || studio?.settings.agent || "";
  const limitWarn =
    limitTick >= 0 && !s.demo && activeAgent
      ? getLowLimitWarning([activeAgent])
      : null;
  const composer = (
    <>
      <div className={"composer" + (limitWarn ? " warn" : "")}>
      {!s.voiceStatus && choices.length > 0 && (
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
      {!!s.files.length&&<div className="upload-row">{s.files.map((name,index)=><Attachment key={s.attachments?.[index]?.id||index} name={name} item={s.attachments?.[index]} call={studioCall} remove={()=>post({type:"remove",index})}/>)}</div>}
      {s.voiceStatus?<Recording state={s} finish={voice} cancel={()=>post({type:"voiceCancel"})}/>:<>
      <textarea
        aria-label="Message"
        onPaste={(e) => {
          const image=Array.from(e.clipboardData.files).find(f=>f.type.startsWith("image/"));
          if(image&&!s.demo){e.preventDefault();void upload(image)}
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
          if(uploading&&e.key==="Enter"){e.preventDefault();return}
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
            <button title="Upload file or image" aria-label="Upload file or image" disabled={loading||uploading||!!s.busy||s.files.length>=4} onClick={()=>void upload()}>
              {uploading?<LoaderCircle className="spin"/>:<Plus/>}
            </button>
            <b />
            <button disabled={!!s.busy} onClick={() => run("/mode")}>
              <Shield />
              {s.mode}
              <ChevronDown />
            </button>
            <i />
            <button
              disabled={!!s.busy}
              title="Switch CLI"
              onClick={() => run("/agent")}
            >
              {s.agent || "Choose CLI"}
            </button>
            <button
              disabled={!!s.busy}
              title="Choose model"
              onClick={() => run("/models")}
            >
              ·{" "}
              {s.busy === "Reading models" ? "Loading…" : s.model || "Default"}{" "}
              <ChevronDown />
            </button>
            {
              <button
                disabled={!!s.busy}
                title="Reasoning effort"
                onClick={() => run("/effort")}
              >
                {s.effort || "Default effort"}
              </button>
            }
            <button title="Dictate" onClick={voice}>
              <Mic />
            </button>
          </>
        )}
        {working && s.busy && (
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
            disabled={!text.trim() || loading||uploading}
            title={s.busy ? "Queue" : "Send"}
            onClick={() => send()}
          >
            <ArrowUp />
          </button>
        )}
      </footer></>}
      </div>
      {limitWarn && (
        <div className="limit-warn" role="alert">
          <AlertCircle />
          <span>
            {limitWarn.provider} · {limitWarn.label} limit low ({limitWarn.pct}% left{limitWarn.reset})
          </span>
        </div>
      )}
    </>
  );
  return (
    <>
      <nav className={left ? "" : "rail"} aria-label="Navigation">
        <header data-tauri-drag-region="" />
        <div className="brand">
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
        </div>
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
        <button title="Search" onClick={() => openModal("search")}>
          <Search />
          {left && (
            <>
              Search
              <i />
              {mod}K
            </>
          )}
        </button>
        <button title="Workflows" onClick={() => openModal("workflows")}>
          <Layers />
          {left && "Workflows"}
        </button>
        <button title="Agents" onClick={() => openModal("agents")}>
          <Users />
          {left && "Agents"}
        </button>
        {left ? (
          <SidebarSections
            s={s}
            loading={loading}
            projects={projects}
            sessionCache={sessionCache}
            sessionMetaCache={sessionMetaCache}
            onOpenProject={(projPath, resumeIdx) =>
              void (projPath
                ? open("path", "", false, projPath, resumeIdx)
                : open("folder"))
            }
            onOpenChat={(resumeIdx) =>
              void open("chat", "", false, undefined, resumeIdx)
            }
            onResume={(i) => {
              follow.current = true;
              void post({ type: "resume", index: i });
            }}
            onDeleteSession={(i) => {
              const cacheKey = s.local ? "chat" : s.path;
              set((prev) => ({
                ...prev,
                sessions: prev.sessions.filter((_, idx) => idx !== i),
                sessionMeta: prev.sessionMeta?.filter((_, idx) => idx !== i),
              }));
              if (cacheKey) {
                setSessionCache((prev) => {
                  const next = {
                    ...prev,
                    [cacheKey]: (prev[cacheKey] || []).filter((_, idx) => idx !== i),
                  };
                  try {
                    localStorage.setItem(SESSION_CACHE_KEY, JSON.stringify(next));
                  } catch {}
                  return next;
                });
                setSessionMetaCache((prev) => {
                  const next = {
                    ...prev,
                    [cacheKey]: (prev[cacheKey] || []).filter((_, idx) => idx !== i),
                  };
                  try {
                    localStorage.setItem(META_CACHE_KEY, JSON.stringify(next));
                  } catch {}
                  return next;
                });
              }
              void post({ type: "deleteSession", index: i });
            }}
            onRemoveProject={(projPath, active) => {
              setProjects((prev) => {
                const next = prev.filter((p) => p.path !== projPath);
                try {
                  localStorage.setItem(PROJECTS_KEY, JSON.stringify(next));
                } catch {}
                return next;
              });
              if (active) void open("chat");
            }}
            onReveal={(projPath) =>
              void invoke("reveal_path", { path: projPath }).catch((e) =>
                warn(String(e)),
              )
            }
            onShowTasks={() => run("/tasks")}
          />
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
        <button title="Settings" onClick={() => openModal("settings")}>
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
            {!s.local && s.name && s.name + "　/　"}
            {title}
          </span>
          <i />
          {working && s.name && !s.demo && (
            <button onClick={() => openModal("settings", "usage")}>Usage</button>
          )}
          {s.local && working && (
            <button
              title="Show chat files"
              onClick={() => post({ type: "reveal" })}
            >
              <FolderOpen />
            </button>
          )}
          {working && s.changes.length > 0 && !right && toggle}
        </header>
        {error && (
          <button className="red" onClick={() => warn("")}>
            {error}
            <X />
          </button>
        )}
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
              {s.local ? "Choose project" : s.name || "Choose project"}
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
                const nearBottom =
                  el.scrollHeight - el.scrollTop - el.clientHeight < 70;
                follow.current = nearBottom;
                setShowJump(!nearBottom);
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
                ) : (() => {
                  const heading = entryTitle(e);
                  return (
                    <article key={i}>
                      <img src={logo} />
                      {heading && <small>{heading}</small>}
                      <Activity steps={e.steps} />
                      {e.rich ? (
                        <Answer text={e.body} open={openFile} />
                      ) : (
                        <div className="body">{e.body}</div>
                      )}
                      {e.summary && <small>{e.summary}</small>}
                    </article>
                  );
                })(),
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
              {showJump && !s.question && (
                <button
                  className="jump-bottom"
                  aria-label="Jump to bottom"
                  title="Jump to bottom"
                  onClick={() => {
                    const el = scroll.current;
                    if (el) el.scrollTo({ top: el.scrollHeight, behavior: "smooth" });
                    follow.current = true;
                    setShowJump(false);
                  }}
                >
                  <ArrowDown />
                </button>
              )}
              {!!s.jobs && (
                <button onClick={() => run("/tasks")}>
                  {s.jobs} background {s.jobs === 1 ? "task" : "tasks"}
                </button>
              )}
              {!!s.queued && (
                <button onClick={() => run("/queue")}>{s.queued} queued</button>
              )}
              {s.question && !s.question.searchable && (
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
              {composer}
            </section>
          </>
        )}
      </main>
      {working && right && s.changes.length > 0 && (
        <Changes
          files={s.changes}
          run={run}
          demo={s.demo}
          close={() => panel(false)}
          locked={!!s.busy || s.mode === "plan"}
          revert={(path) => post({ type: "revert", path })}
        />
      )}
      {modal && modal === "search" && (
        <div className="studio-backdrop" onClick={() => setModal(null)}>
          <div
            className="studio-loading-modal"
            role="dialog"
            aria-modal="true"
            aria-label="Search chats"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="studio-header">
              <Search style={{ width: 15, height: 15 }} />
              <input
                autoFocus
                style={{ flex: 1, outline: "none", fontSize: 13.5 }}
                placeholder="Search saved chats…"
                value={searchText}
                onChange={(e) => setSearchText(e.target.value)}
              />
              <button
                className="studio-btn ghost icon"
                aria-label="Close"
                onClick={() => setModal(null)}
              >
                <X />
              </button>
            </div>
            <div className="studio-rail-scroll" style={{ maxHeight: 360 }}>
              {loading && !s.name ? (
                <div className="studio-loading-body">
                  <LoaderCircle className="studio-spin" style={{ width: 20, height: 20 }} />
                  <span>Loading chats…</span>
                </div>
              ) : (
                (() => {
                  const hits = s.sessions
                    .map((label, i) => ({ label, i }))
                    .filter((x) =>
                      x.label.toLowerCase().includes(searchText.trim().toLowerCase()),
                    );
                  if (!hits.length)
                    return (
                      <div className="studio-loading-body">
                        <span>No matching chats.</span>
                      </div>
                    );
                  return hits.map((x) => (
                    <button
                      key={x.i}
                      className={`studio-rail-item row ${x.i === s.current ? "active" : ""}`}
                      onClick={() => {
                        setModal(null);
                        follow.current = true;
                        void post({ type: "resume", index: x.i });
                      }}
                    >
                      <MessageSquare style={{ width: 14, height: 14 }} />
                      <span>{x.label}</span>
                    </button>
                  ));
                })()
              )}
            </div>
          </div>
        </div>
      )}
      {modal && modal !== "search" && !studio && (
        <div className="studio-backdrop" onClick={() => setModal(null)}>
          <div
            className="studio-loading-modal"
            role="dialog"
            aria-modal="true"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="studio-header">
              <strong style={{ fontSize: 14, textTransform: "capitalize" }}>
                {modal === "agents" ? "Specialists" : modal}
              </strong>
              <i />
              <button
                className="studio-btn ghost icon"
                aria-label="Close"
                onClick={() => setModal(null)}
              >
                <X />
              </button>
            </div>
            <div className="studio-loading-body">
              <LoaderCircle className="studio-spin" style={{ width: 22, height: 22 }} />
              <span>Loading {modal === "agents" ? "specialists" : modal}…</span>
            </div>
          </div>
        </div>
      )}
      {modal && studio && modal === "workflows" && (
        <WorkflowStudio
          studio={studio}
          call={studioCall}
          run={runFromStudio}
          close={() => setModal(null)}
          locked={!!s.busy}
        />
      )}
      {modal && studio && modal === "agents" && (
        <AgentsStudio
          studio={studio}
          call={studioCall}
          run={runFromStudio}
          close={() => setModal(null)}
          locked={!!s.busy}
        />
      )}
      {modal && studio && modal === "settings" && (
        <SettingsStudio
          accounts={accounts}
          studio={studio}
          call={studioCall}
          close={() => setModal(null)}
          revealLocal={() => void post({ type: "reveal" })}
          changeFolder={() => {
            setModal(null);
            void open("folder");
          }}
          initialSection={settingsTab}
          mod={mod}
          locked={!!s.busy}
        />
      )}
      {setup&&studio&&<Setup studio={studio} call={studioCall} close={()=>{localStorage.setItem("tria.setup","done");finishSetup(true)}}/>}
      {s.question && (s.question.searchable || !working) && (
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
