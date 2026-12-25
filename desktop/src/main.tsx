import {Setup,Recording,Attachment} from "./ComposerExtras";
import { Message as Answer } from "./Message";
import { useCallback, useEffect, useLayoutEffect, useState, useRef } from "react";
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
  AudioLines,
  ArrowUp,
  Square,
  X,
  LoaderCircle,
  AlertCircle,
  Copy,
  Check,
  ThumbsDown,
  Undo2,
  Leaf,
  Sparkles,
} from "lucide-react";
import { argCommands, commandDraft, slashToken } from "../../src/core/commands.mjs";
import { catalog, chatMatches } from "./chatCommands";
import { empty, sample, type Message, type State } from "./state";
import { Activity, EffortPopover, FilesChangedCard, QuestionBox, Changes } from "./components";
import { WorkflowStudio } from "./WorkflowStudio";
import { AgentsStudio } from "./AgentsStudio";
import {useProviderAccounts} from "./ProviderAccounts";
import { SettingsStudio } from "./SettingsStudio";
import {
  getLowLimitWarning,
  readStoredLimits,
  writeStoredLimit,
} from "./SettingsPanels";
import { SidebarSections, type SavedProject } from "./SidebarSections";
import {
  applyDesktopPrefs,
  notifyDone,
  readDesktopPrefs,
  type DesktopPrefs,
} from "./desktopPrefs";
import { readJson } from "./storage";
import type { StudioSnapshot } from "./studioTypes";
import { Logo } from "./Logo";
import mountain from "./mountain.webp";
import "./style.css";
import "./studio.css";

const mod = navigator.platform.includes("Mac") ? "⌘" : "Ctrl+";
const demoTask = "Add Google sign-in without breaking email login.";
const PROJECTS_KEY = "tria.projects";
const LAST_TARGET_KEY = "tria.lastTarget";
const SESSION_CACHE_KEY = "tria.sessionsCache";
const META_CACHE_KEY = "tria.sessionMetaCache";
function readSavedProjects(): SavedProject[] {
  const list = readJson<unknown>(PROJECTS_KEY, []);
  return Array.isArray(list)
    ? list.filter((p) => p && typeof p.name === "string" && typeof p.path === "string" && p.path)
    : [];
}
function readSessionCache(): Record<string, string[]> {
  const raw = readJson<unknown>(SESSION_CACHE_KEY, {});
  return raw && typeof raw === "object" ? (raw as Record<string, string[]>) : {};
}
function readMetaCache(): Record<string, { a: string; model: string }[]> {
  const raw = readJson<unknown>(META_CACHE_KEY, {});
  return raw && typeof raw === "object"
    ? (raw as Record<string, { a: string; model: string }[]>)
    : {};
}
const MAX_WORKERS = 5;
const MAX_CACHE_PROJECTS = 20;
const MAX_LOG_IMAGES = 3;
const MAX_LOG_ENTRIES = 120;
const LOG_WINDOW = 50;
const MAX_ATTACHMENTS = 10;
const MAX_IMAGE_EDGE = 1568;

function readAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(Error("Could not read the image."));
    reader.readAsDataURL(file);
  });
}

async function optimizeImage(file: File): Promise<string> {
  const raw = await readAsDataUrl(file);
  if (file.type === "image/gif") return raw;
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      const longEdge = Math.max(img.naturalWidth, img.naturalHeight);
      if (!longEdge || longEdge <= MAX_IMAGE_EDGE) return resolve(raw);
      const scale = MAX_IMAGE_EDGE / longEdge;
      const w = Math.max(1, Math.round(img.naturalWidth * scale));
      const h = Math.max(1, Math.round(img.naturalHeight * scale));
      const canvas = document.createElement("canvas");
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext("2d");
      if (!ctx) return resolve(raw);
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = "high";
      ctx.drawImage(img, 0, 0, w, h);
      const out = canvas.toDataURL("image/webp", 0.9);
      resolve(out.startsWith("data:image/webp") ? out : raw);
    };
    img.onerror = () => resolve(raw);
    img.src = raw;
  });
}
function capRecord<T>(rec: Record<string, T>, max = MAX_CACHE_PROJECTS): Record<string, T> {
  const keys = Object.keys(rec);
  if (keys.length <= max) return rec;
  const out: Record<string, T> = {};
  for (const k of keys.slice(-max)) out[k] = rec[k];
  return out;
}
function trimLogImages(log: State["log"], keep = MAX_LOG_IMAGES): State["log"] {
  let seen = 0;
  let changed = false;
  const out = [...log];
  for (let i = out.length - 1; i >= 0; i--) {
    const body = out[i].body;
    if (!body || (!body.includes("data:image/") && !body.includes("data:video/")))
      continue;
    if (seen < keep) {
      seen++;
      continue;
    }
    const next = body.replace(
      /!?\[[^\]]*\]\(data:(?:image|video)\/[^)]+\)/g,
      "(Earlier media preview trimmed from memory)",
    );
    if (next !== body) {
      out[i] = { ...out[i], body: next };
      changed = true;
    }
  }
  return changed ? out : log;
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
type Task = {
  stream: Channel<Message>;
  state: State;
  studio: StudioSnapshot | null;
  pending: number;
  draft: string;
  error: string;
  unviewed?: boolean;
};
const taskScope = (state: State) => state.local ? "chat" : state.path || "";
const taskName = (state: State) => state.sessions[state.current] ||
  state.log.find(e => e.title === "You")?.body || state.name || "New chat";
const activeTask = ({pending, state}: Task) =>
  !!(pending || state.busy || state.queued || state.jobs || state.question || state.voiceStatus);

function App() {
  const [s, set] = useState<State>(empty),
    [logLimit, setLogLimit] = useState(LOG_WINDOW),
    [text, setText] = useState(""),
    [error, warn] = useState(""),
    [loading, load] = useState(false);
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
    [searchText, setSearchText] = useState(""),
    [effortOpen, setEffortOpen] = useState(false);
  const input = useRef<HTMLTextAreaElement>(null),
    scroll = useRef<HTMLDivElement>(null),
    channel = useRef<Channel<Message> | null>(null),
    follow = useRef(true),
    studioSeq = useRef(0),
    studioWaiters = useRef(
      new Map<number, { worker: number; resolve: (v: unknown) => void; reject: (e: Error) => void }>(),
    );
  const tasks = useRef(new Map<number, Task>());
  const keys = useRef(new Map<string, string[]>());
  // Text stays in this window. An unsaved chat has one draft slot per workspace.
  const drafts = useRef(new Map<string, Map<string, string>>());
  const lastDraft = useRef(new Map<string, string>());
  function stashDraft(state: State, value: string) {
    const workspace = taskScope(state);
    if (!workspace || state.demo) return;
    const key = state.sessionKeys?.[state.current] ?? "";
    const entries = drafts.current.get(workspace) ?? new Map<string, string>();
    if (value) entries.set(key, value);
    else entries.delete(key);
    if (entries.size) drafts.current.set(workspace, entries);
    else drafts.current.delete(workspace);
    if (value && key) lastDraft.current.set(workspace, key);
    else lastDraft.current.delete(workspace);
  }
  function takeDraft(state: State) {
    const entries = drafts.current.get(taskScope(state));
    const key = state.sessionKeys?.[state.current] ?? "";
    const value = entries?.get(key) ?? "";
    entries?.delete(key);
    return value;
  }
  const [, redrawTasks] = useState(0);
  const refreshTasks = () => redrawTasks(n => n + 1);
  const current = tasks.current.get(channel.current?.id ?? -1);
  // Derive both lists from worker creation order. Selection must never
  // change a task's position, key or title.
  const workers = [...tasks.current.values()];
  const background = workers.filter(task => task !== current);
  const waiting = background.filter(t => t.state.question);
  const scope = taskScope(s);
  const protectedTask = !!current && activeTask(current);
  const working = !!(
    s.log.length ||
    (s.busy && s.busy !== "Reading models") ||
    s.demo ||
    s.live
  );
  useLayoutEffect(() => {
    if (current) current.draft = text;
  }, [current, text]);
  const recall = useRef({ offset: 0, draft: "" });
  useLayoutEffect(() => {
    recall.current = { offset: 0, draft: "" };
  }, [current?.stream.id, s.sessionKeys?.[s.current]]);
  function edit(value: Parameters<typeof setText>[0]) {
    recall.current.offset = 0;
    setText(value);
  }
  function recallPrompt(older: boolean) {
    const history = s.sentHistory;
    if (!history?.length) return;
    const cursor = recall.current;
    if (!cursor.offset) cursor.draft = text;
    cursor.offset = Math.max(0, Math.min(history.length, cursor.offset + (older ? 1 : -1)));
    setText(cursor.offset ? history[history.length - cursor.offset] : cursor.draft);
    select(0);
    dismiss(false);
  }
  const choices = hide || s.demo ? [] : chatMatches(text, s.extras);
  const token = slashToken(text);
  const mirror = useRef<HTMLDivElement>(null);
  function completeCommand(name: string) {
    edit(commandDraft(name));
    select(0);
    dismiss(false);
    input.current?.focus();
  }
  const title =
    s.sessions[s.current] ||
    s.log.find((e) => e.title === "You")?.body ||
    "New chat";
  function post(message: object) {
    return invoke("request", { worker: channel.current?.id, message }).catch((e) => warn(String(e)));
  }
  const studioCall = useCallback(
    <T = unknown,>(action: string, payload: Record<string, unknown> = {}) =>
      new Promise<T>((resolve, reject) => {
        const id = ++studioSeq.current;
        const worker = channel.current?.id;
        if (worker === undefined) return reject(new Error("No active chat"));
        // Switching workspaces can close the worker during the initial probe.
        const timer = action === "auth.status" ? window.setTimeout(()=>{
          if(studioWaiters.current.delete(id))reject(new Error("Account check timed out"));
        },25000) : undefined;
        studioWaiters.current.set(id, { worker,
          resolve: value=>{window.clearTimeout(timer);resolve(value as T);},
          reject: error=>{window.clearTimeout(timer);reject(error);},
        });
        invoke("request", { worker,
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
  const [setupDone,finishSetup]=useState(()=>{try{return localStorage.getItem("tria.setup")==="done";}catch{return false;}});
  const [uploading,setUploading]=useState(false);
  const [projects, setProjects] = useState<SavedProject[]>(readSavedProjects);
  const sidebarWrites = useRef(Promise.resolve());
  const legacyCleared = useRef(false);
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
          Array.isArray(disk?.projects)
            ? disk.projects.filter(
                (p) => p && typeof p.name === "string" && typeof p.path === "string" && p.path,
              )
            : readSavedProjects();
        const cache =
          disk?.sessionCache && typeof disk.sessionCache === "object"
            ? disk.sessionCache
            : readSessionCache();
        const meta =
          disk?.sessionMetaCache && typeof disk.sessionMetaCache === "object"
            ? disk.sessionMetaCache
            : readMetaCache();
        setProjects(projs);
        setSessionCache(cache);
        setSessionMetaCache(meta);
        const saved =
          typeof disk?.lastTarget === "string"
            ? disk.lastTarget
            : (() => { try { return localStorage.getItem(LAST_TARGET_KEY); } catch { return null; } })();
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
        const saved = (() => { try { return localStorage.getItem(LAST_TARGET_KEY); } catch { return null; } })();
        const known = saved && readSavedProjects().some((p) => p.path === saved);
        if (known) void open("path", "", false, saved);
        else void open("chat");
      });
    return () => {
      active = false;
    };
  }, []);
  useEffect(() => {
    if (!sidebarLoaded || !s.name || s.demo || loading) return;
    const lastTarget = s.local
      ? "chat"
      : s.path || (() => { try { return localStorage.getItem(LAST_TARGET_KEY); } catch { return null; } })() || "chat";
    // Project membership is independent of the workspace currently showing chats.
    const data = {
      projects,
      lastTarget,
      sessionCache: capRecord(sessionCache),
      sessionMetaCache: capRecord(sessionMetaCache),
    };
    sidebarWrites.current = sidebarWrites.current
      .then(async () => {
        await invoke<void>("save_sidebar", { data });
        if (!legacyCleared.current) {
          legacyCleared.current = true;
          try {
            localStorage.removeItem(PROJECTS_KEY);
            localStorage.removeItem(LAST_TARGET_KEY);
            localStorage.removeItem(SESSION_CACHE_KEY);
            localStorage.removeItem(META_CACHE_KEY);
          } catch {}
        }
      })
      .catch((error) => warn("Could not save the sidebar. " + String(error)));
  }, [sidebarLoaded, projects, sessionCache, sessionMetaCache, s.local, s.path, s.demo, s.name, loading]);
  useEffect(() => {
    if (s.demo || !s.name || loading) return;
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
        return next;
      });
      if (s.sessionMeta) {
        setSessionMetaCache((prev) => {
          const current = prev[cacheKey];
          if (current?.length === s.sessionMeta!.length &&
              current.every((m,i) => m.a === s.sessionMeta![i].a && m.model === s.sessionMeta![i].model)) return prev;
          const next = { ...prev, [cacheKey]: s.sessionMeta! };
          return next;
        });
      }
    }
  }, [loading, s.demo, s.local, s.name, s.path, s.sessions, s.sessionMeta]);
  const [limitTick, setLimitTick] = useState(0);
  const [prefs, setPrefs] = useState<DesktopPrefs>(() => {
    const initial = readDesktopPrefs();
    applyDesktopPrefs(initial);
    return initial;
  });
  useEffect(() => {
    const syncPrefs = () => {
      const next = readDesktopPrefs();
      applyDesktopPrefs(next);
      setPrefs(next);
    };
    window.addEventListener("tria:prefs", syncPrefs);
    return () => window.removeEventListener("tria:prefs", syncPrefs);
  }, []);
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
    if (!studio || s.demo || !s.name) return;
    void studioCall("privacy.localOnly", { enabled: prefs.localOnly }).catch(() => {});
  }, [Boolean(studio), s.demo, s.name, prefs.localOnly]);
  useEffect(() => {
    if (!studio || s.demo || !s.name || s.busy) return;
    const id = s.agent || studio.settings.agent || "";
    if (!["codex", "agy"].includes(id) || !studio.available.includes(id)) return;
    const last = readStoredLimits()[id]?.at || 0;
    if (Date.now() - last < 120000) return;
    let alive = true;
    studioCall<{ name: string; rows: { label: string; pct: number; reset: string }[] }[]>(
      "usage.limits",
      { provider: id },
    )
      .then((data) => {
        if (alive) writeStoredLimit(id, data.length ? data : "No limits reported.");
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [s.demo, s.name, s.busy, s.agent, studio?.settings.agent, studio?.available.join(",")]);
  async function upload(images?:File[]){
    if(uploading||loading||s.demo)return;
    setUploading(true);warn("");
    try{
      if(images?.length){
        const remaining = Math.max(0, MAX_ATTACHMENTS - s.files.length);
        const batch = images.slice(0, remaining);
        for (const image of batch) {
          if(image.size>20*1024**2)throw Error("Choose an image up to 20 MiB.");
          const data = await optimizeImage(image);
          await studioCall("attachments.add",{image:data});
        }
        if (images.length > batch.length) {
          warn(
            batch.length === 0
              ? `Maximum ${MAX_ATTACHMENTS} attachments per turn.`
              : `Attached ${batch.length} image(s); max ${MAX_ATTACHMENTS} attachments per turn.`,
          );
        }
      }else{
        const paths=await invoke<string[]>("choose_attachments");
        if(paths.length)await studioCall("attachments.add",{paths});
      }
    }catch(e){warn(String(e))}
    finally{setUploading(false);input.current?.focus()}
  }
  const [openFiles, setOpenFiles] = useState<
    { path: string; label?: string; content: string; mediaUrl?: string; mediaKind?: "image" | "video" }[]
  >([]);
  const [rightTab, setRightTab] = useState<string>("changes");
  const [browserTarget, setBrowserTarget] = useState<string>("");
  const openUrl = useCallback((url: string) => {
    setBrowserTarget(url);
    setRightTab("browser");
    panel(true);
  }, []);
  const openMedia = useCallback(
    (src: string, label?: string, kind: "image" | "video" = "image") => {
      const cleanLabel =
        (label || (kind === "video" ? "Video" : "Image")).trim() ||
        (kind === "video" ? "Video" : "Image");
      const tabId = src.startsWith("data:")
        ? `media:${kind}:${src.length}:${src.slice(-16)}`
        : `media:${src}`;
      setOpenFiles((prev) => [
        ...prev.filter((f) => f.path !== tabId).slice(-7),
        { path: tabId, label: cleanLabel, content: "", mediaUrl: src, mediaKind: kind },
      ]);
      setRightTab(tabId);
      panel(true);
    },
    [],
  );
  const refreshOpenFile = useCallback((filePath: string) => {
    void studioCall<{ path: string; content: string; mediaUrl?: string; mediaKind?: "image" | "video" }>("file.preview", { path: filePath })
      .then((res) => {
        setOpenFiles((prev) =>
          prev.some((f) => f.path === res.path)
            ? prev.map((f) => (f.path === res.path ? res : f))
            : prev,
        );
      })
      .catch(() => {});
  }, []);
  useEffect(() => {
    if (!rightTab || rightTab === "changes" || rightTab === "browser") return;
    if (s.changes.some((c) => c.path === rightTab)) refreshOpenFile(rightTab);
  }, [s.changes, rightTab, refreshOpenFile]);
  const openFile = useCallback((filePath: string) => {
    if (/\.(md|markdown|mdx|txt|json|toml|ya?ml|mjs|cjs|js|jsx|ts|tsx|css|scss|html?|svg|py|rs|go|java|c|cpp|h|rb|php|sh|sql|xml|csv|svelte|vue|png|jpe?g|webp|gif|bmp|ico|mp4|webm|mov|m4v)$/i.test(filePath)) {
      void studioCall<{ path: string; content: string; mediaUrl?: string; mediaKind?: "image" | "video" }>("file.preview", { path: filePath })
        .then((res) => {
          setOpenFiles((prev) => [
            ...prev.filter((f) => f.path !== res.path).slice(-7),
            res,
          ]);
          setRightTab(res.path);
          panel(true);
        })
        .catch(() => void post({ type: "file", path: filePath }));
      return;
    }
    void post({ type: "file", path: filePath });
  }, []);
  function submitMessage(text: string) {
    const task = tasks.current.get(channel.current?.id ?? -1);
    if (!task) return;
    task.pending++;
    refreshTasks();
    void studioCall("chat.submit", { text })
      .catch(error => {
        task.error = String(error);
        if (channel.current === task.stream) warn(task.error);
      })
      .finally(() => { task.pending--; refreshTasks(); });
  }

  function release(task: Task) {
    const worker = task.stream.id;
    tasks.current.delete(worker);
    for (const [id, waiter] of studioWaiters.current) {
      if (waiter.worker !== worker) continue;
      studioWaiters.current.delete(id);
      waiter.reject(new Error("Chat closed"));
    }
    void invoke("close_worker", { worker }).catch(e => warn(String(e)));
  }

  function activate(task: Task, keepModal = false) {
    if (task === current) return;
    if (current) {
      current.error = error;
      if (!activeTask(current)) {
        stashDraft(current.state, current.draft);
        release(current);
      }
    }
    channel.current = task.stream;
    task.unviewed = false;
    if (!task.state.demo && background.includes(task))
      void post({ type: "refreshSessions" });
    follow.current = true;
    setLogLimit(LOG_WINDOW);
    setOpenFiles([]);
    setRightTab("changes");
    setBrowserTarget("");
    pendingDislike.current = false;
    setDislikedIdx(null);
    set(task.state);
    setStudio(task.studio);
    if (!keepModal) setModal(null);
    edit(task.draft);
    warn(task.error);
    select(0);
    dismiss(false);
    refreshTasks();
  }

  function navigate(destination: string, index?: number) {
    if (loading || uploading) return;
    const same = destination === scope;
    if (!same && index === undefined) {
      const saved = lastDraft.current.get(destination);
      const last = saved ? keys.current.get(destination)?.indexOf(saved) : undefined;
      if (last !== undefined && last >= 0) index = last;
    }
    if (same && index === s.current) return;
    const key = index === undefined ? undefined :
      (same ? s.sessionKeys : keys.current.get(destination))?.[index];
    const existing = background.find(({state}) =>
      taskScope(state) === destination && (index === undefined ||
        (key ? state.sessionKeys?.[state.current] === key : state.current === index)));
    if (existing) return activate(existing);
    if (same && !protectedTask && index !== undefined) {
      follow.current = true;
      void post({ type: "resume", index, key });
    } else void open(destination === "chat" ? "chat" : "path", "", false,
      destination === "chat" ? undefined : destination, index, key);
  }

  async function open(
    target: "folder" | "demo" | "chat" | "path" = "folder",
    then = "",
    clearDraft = false,
    folderPath?: string,
    resumeIndex?: number,
    resumeKey?: string,
    keepModal = false,
  ) {
    if (loading || uploading) return;
    load(true);
    warn("");
    const stream = new Channel<Message>();
    const task: Task = { stream, state: empty, studio: null, pending: 0, draft: "", error: "" };
    let first = true;
    let workspacePath = folderPath;
    stream.onmessage = (e) => {
      if (!first && !tasks.current.has(stream.id)) return;
      const visible = channel.current === stream;
      if (e.type === "close") {
        if (visible) void getCurrentWindow().close();
        return;
      }
      if (e.type === "toggleFiles") {
        if (visible) panel(r => !r);
        return;
      }
      if (e.type === "offline") {
        release(task);
        if (first || visible) load(false);
        if (visible) {
          channel.current = null;
          set(empty);
          setStudio(null);
          setModal(null);
        }
        warn(
          taskName(task.state) +
            " disconnected." +
            (e.detail ? " " + e.detail : ""),
        );
        refreshTasks();
        return;
      }
      if (e.type === "projectPath") {
        workspacePath = e.path;
        return;
      }
      if (e.type === "studio") {
        task.studio = e.data as StudioSnapshot;
        if (visible) setStudio(task.studio);
        return;
      }
      if (e.type === "studioResult") {
        const waiter = studioWaiters.current.get(e.id);
        if (waiter?.worker === stream.id) {
          studioWaiters.current.delete(e.id);
          if (e.ok) waiter.resolve(e.data);
          else waiter.reject(new Error(e.error || "Request failed"));
        }
        return;
      }
      if (e.type === "error" || (e.type === "notice" && target !== "demo")) {
        task.error = e.text;
        if (visible || first) warn(e.text);
        return;
      }
      if (e.type === "draft") {
        const append = (t: string) => e.text.startsWith("/") ? e.text : t ? t + " " + e.text : e.text;
        if (visible) { edit(append); input.current?.focus(); }
        else task.draft = append(task.draft);
        return;
      }
      const before = task.state;
      if (e.type === "state" || e.type === "progress") {
        const local = target === "chat";
        const path = local ? "" : workspacePath || e.path;
        if (first && !local && path) {
          const project = { name: e.name, path };
          setProjects(prev => {
            if (prev.some(p => p.path === path)) return prev;
            return [...prev, project];
          });
        }
        task.state = e.type === "state"
          ? { ...e, log: trimLogImages(e.log.slice(-MAX_LOG_ENTRIES)), local, path }
          : { ...before, ...e, local, path };
      } else task.state = sample(before, e);
      const state = task.state;
      const dest = taskScope(state);
      if (first) {
        first = false;
        tasks.current.set(stream.id, task);
        if (tasks.current.size > MAX_WORKERS) {
          for (const [wid, candidate] of tasks.current) {
            if (wid === stream.id || candidate === current || activeTask(candidate)) continue;
            stashDraft(candidate.state, candidate.draft);
            release(candidate);
            if (tasks.current.size <= MAX_WORKERS) break;
          }
        }
        if (!clearDraft && target !== "demo" && resumeIndex === undefined)
          task.draft = takeDraft(state) || (!current ? text : "");
        activate(task, keepModal);
        load(false);
        if (then) submitMessage(then);
        else if (typeof resumeIndex === "number" && resumeIndex >= 0)
          void post({ type: "resume", index: resumeIndex, key: resumeKey });
      } else if (visible) {
        // The same worker can resume a different conversation. A first save
        // changes the sidebar index but keeps currentKey and the live draft.
        if (state.currentKey && before.currentKey !== state.currentKey) {
          if (before.current < 0 || state.sessionKeys?.includes(before.currentKey ?? "")) {
            // A newly launched worker briefly shows an empty chat before resume.
            if (before.current >= 0 || task.draft) stashDraft(before, task.draft);
          }
          task.draft = takeDraft(state);
          edit(task.draft);
          select(0);
          dismiss(false);
        }
        set(state);
      } else {
        if (state.question && before.question?.id !== state.question.id)
          void invoke("task_attention").catch(() => {});
        if (before.busy !== state.busy || before.question?.id !== state.question?.id ||
            before.jobs !== state.jobs || before.current !== state.current) refreshTasks();
        if (before.busy && !state.busy && dest !== taskScope(tasks.current.get(channel.current?.id ?? -1)?.state || empty)) {
          setSessionCache(prev => ({ ...prev, [dest]: state.sessions }));
          setSessionMetaCache(prev => ({ ...prev, [dest]: state.sessionMeta || [] }));
          if (state.sessionKeys) keys.current.set(dest, state.sessionKeys);
        }
      }
      if (!visible && state.busy) task.unviewed = false;
      if (before.busy && before.busy !== "Reading models" && !state.busy && !state.demo) {
        if (!visible) {
          task.unviewed = true;
          refreshTasks();
        }
        notifyDone(
          "Tria",
          state.name ? `${state.name} finished.` : "Task finished.",
        );
        for (const sibling of tasks.current.values()) {
          if (sibling === task || taskScope(sibling.state) !== dest) continue;
          void invoke("request", { worker: sibling.stream.id, message: {type: "refreshSessions"} })
            .catch(() => {});
        }
      }
      if (channel.current === stream && state.sessionKeys) keys.current.set(dest, state.sessionKeys);
    };
    try {
      if (!(await invoke("open_project", { target, ...(folderPath ? { path: folderPath } : {}), events: stream }))) load(false);
    } catch (e) {
      warn(String(e));
      load(false);
    }
  }
  function run(line: string, clearDraft = false) {
    if (loading) return;
    const command=line.trim();
    if (["/usage","/usage local"].includes(command)) return openModal("settings","usage");
    if (command==="/tools") {
      edit("/");select(0);dismiss(false);input.current?.focus();return;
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
    submitMessage(line);
  }
  const [copiedIdx, setCopiedIdx] = useState<number | null>(null);
  const [dislikedIdx, setDislikedIdx] = useState<number | null>(null);
  const pendingDislike = useRef(false);
  const copyText = (text: string, idx: number) => {
    void navigator.clipboard?.writeText(text).catch(() => {});
    setCopiedIdx(idx);
    setTimeout(() => setCopiedIdx((cur) => (cur === idx ? null : cur)), 1400);
  };
  function send(value = text) {
    if (!value.trim() || loading||uploading) return;
    let outbound = value;
    if (!s.demo && pendingDislike.current && !value.trim().startsWith("/")) {
      outbound = `Note: previous answer missed the mark.\n${value}`;
      pendingDislike.current = false;
      setDislikedIdx(null);
    }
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
    } else run(outbound, true);
    if (value.trim()==="/tools") return;
    if (s.name || ["/settings","/improve","/auth","/usage","/usage local","/workflow","/workflows","/agents"].includes(value.trim())) edit("");
    select(0);
    dismiss(false);
  }
  function fresh() {
    setOpenFiles([]);
    setRightTab("changes");
    pendingDislike.current = false;
    setDislikedIdx(null);
    if (s.current < 0) edit("");
    warn("");
    dismiss(false);
    select(0);
    if (!s.local || s.demo || protectedTask) {
      void open("chat", "", true);
    } else if (s.name && !s.busy) {
      run("/new");
    }
    input.current?.focus();
  }
  function voice() {
    if (!s.name) run("/transcribe");
    else void post({ type: "voice" });
  }
  function recordAudio() {
    if (!s.name) run("/record");
    else void post({ type: "record" });
  }
  function openModal(
    target: "workflows" | "agents" | "settings" | "search",
    tab: "general" | "usage" | "providers" | "context" = "general",
  ) {
    if (target === "search") setSearchText("");
    if (target === "settings") setSettingsTab(tab);
    setModal(target);
    if (!s.name || s.demo) {
      if (!loading) void open("chat", "", false, undefined, undefined, undefined, true);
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
      if (k === "n") fresh();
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
  }, [s.question?.id,setup,modal,loading,!!s.voiceStatus,s.demo,s.path,s.current]);
  useEffect(() => {
    document
      .querySelector(".matches .selected")
      ?.scrollIntoView({ block: "nearest" });
  }, [idx]);
  useLayoutEffect(() => {
    const el = input.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = Math.min(180, Math.max(48, el.scrollHeight)) + "px";
    const layer = mirror.current;
    if (!layer) return;
    const sync = () => {
      layer.style.width = el.clientWidth + "px";
      layer.scrollTop = el.scrollTop;
    };
    sync();
    const observer = new ResizeObserver(sync);
    observer.observe(el);
    return () => observer.disconnect();
  }, [text, working, !!s.voiceStatus]);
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
              onMouseDown={e => e.preventDefault()}
              onClick={() => completeCommand(key)}
            >
              <span>/{key}</span> <small>{catalog[key] || "Custom command"}</small>
            </button>
          ))}
        </div>
      )}
      {!!s.files.length&&<div className="upload-row">{s.files.map((name,index)=><Attachment key={s.attachments?.[index]?.id||index} name={name} item={s.attachments?.[index]} call={studioCall} remove={()=>post({type:"remove",index})}/>)}</div>}
      {s.voiceStatus?<Recording state={s} finish={voice} cancel={()=>post({type:"voiceCancel"})}/>:<>
      <div className={"message-field" + (token ? " has-command" : "")}>
      {token && <div className="command-mirror" aria-hidden="true" ref={mirror}>
        <span>{token}</span>{text.slice(token.length)}{"\u200b"}
      </div>}
      <textarea
        onScroll={e => { if (mirror.current) mirror.current.scrollTop = e.currentTarget.scrollTop; }}
        aria-label="Message"
        onPaste={(e) => {
          const images=Array.from(e.clipboardData.files).filter(f=>f.type.startsWith("image/"));
          if(images.length&&!s.demo){e.preventDefault();void upload(images)}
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
          if (e.shiftKey && !e.ctrlKey && !e.metaKey && !e.altKey &&
              (e.key === "ArrowUp" || e.key === "ArrowDown") && s.sentHistory?.length) {
            e.preventDefault();
            recallPrompt(e.key === "ArrowUp");
            return;
          }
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
            if (e.key === "Tab") completeCommand(choices[idx] ?? choices[0]);
            else
              select(
                (idx + (e.key === "ArrowUp" ? -1 : 1) + choices.length) %
                  choices.length,
              );
          }
          if (e.key === "Enter") {
            const shouldSend = prefs.sendOnEnter
              ? !e.shiftKey
              : e.metaKey || e.ctrlKey;
            if (!shouldSend) return;
            e.preventDefault();
            if (e.repeat) return;
            if (choices.length) {
              const choice = choices[idx] ?? choices[0];
              if (!s.extras.includes(choice) && !argCommands.has(choice)) {
                if (loading || uploading) return;
                edit("");
                select(0);
                dismiss(false);
                run("/" + choice);
              } else {
                completeCommand(choice);
              }
            } else send();
          }
        }}
      />
      </div>
      <footer>
        {s.demo ? (
          <button disabled={!!s.busy} onClick={() => send(demoTask)}>
            <Play />
            Run demo
          </button>
        ) : (
          <>
            <button title="Upload file or image" aria-label="Upload file or image" disabled={loading||uploading||s.demo||s.files.length>=MAX_ATTACHMENTS} onClick={()=>void upload()}>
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
              type="button"
              disabled={!!s.busy}
              title={
                studio?.settings.autoModel
                  ? "Auto model switching: ON (switches agent, model & effort per task)"
                  : "Auto model switching: OFF (click to enable)"
              }
              aria-pressed={Boolean(studio?.settings.autoModel)}
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: 4,
                ...(studio?.settings.autoModel ? { color: "#4ac93b", fontWeight: 600 } : {}),
              }}
              onClick={() =>
                void studioCall("settings.update", {
                  patch: { autoModel: !studio?.settings.autoModel },
                })
              }
            >
              <Sparkles style={{ width: 12, height: 12 }} />
              Auto
            </button>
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
                type="button"
                disabled={!!s.busy}
                title="Reasoning effort & Eco mode"
                aria-expanded={effortOpen}
                style={{ display: "inline-flex", alignItems: "center", gap: 4 }}
                onClick={() => setEffortOpen((o) => !o)}
              >
                {s.effort || "Default effort"}
                {studio?.settings.economyMode && (
                  <Leaf style={{ width: 12, height: 12, color: "#4ac93b" }} />
                )}
              </button>
            }
            <button title="Dictate text (speech to text)" aria-label="Dictate text" onClick={voice}>
              <AudioLines />
            </button>
            <button
              title="Record audio clip & attach"
              aria-label="Record audio clip"
              disabled={loading || uploading || s.files.length >= MAX_ATTACHMENTS}
              onClick={recordAudio}
            >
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
        {!s.demo && s.busy && text.trim() && (
          <button
            type="button"
            className="studio-btn sm"
            disabled={loading || uploading}
            title="Inject context into the running task without restarting"
            onClick={() => {
              const note = text.trim();
              if (!note) return;
              edit("");
              void studioCall("chat.inject", { text: note }).catch((e) => warn(String(e)));
            }}
          >
            + Context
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
      {effortOpen && !s.demo && (
        <EffortPopover
          agent={activeAgent}
          model={s.model || ""}
          effort={s.effort || ""}
          eco={Boolean(studio?.settings.economyMode)}
          autoModel={Boolean(studio?.settings.autoModel)}
          call={studioCall}
          onPickModel={() => run("/models")}
          onSetEffort={(next) =>
            void studioCall("settings.update", {
              patch: { effort: next, effortAgent: activeAgent },
            })
          }
          onToggleEco={() =>
            void studioCall("settings.update", {
              patch: { economyMode: !studio?.settings.economyMode },
            })
          }
          onToggleAutoModel={() =>
            void studioCall("settings.update", {
              patch: { autoModel: !studio?.settings.autoModel },
            })
          }
          onClose={() => setEffortOpen(false)}
        />
      )}
      </div>
      {limitWarn && (
        <div className="limit-warn" role="alert">
          <AlertCircle />
          <span>
            {limitWarn.provider} · {limitWarn.label} limit low ({limitWarn.pct}% left{limitWarn.reset})
          </span>
          {!studio?.settings.economyMode && (
            <button
              type="button"
              className="studio-btn sm primary"
              style={{ marginLeft: "auto" }}
              onClick={() => void studioCall("settings.update", { patch: { economyMode: true } })}
            >
              Economy mode
            </button>
          )}
          <button
            type="button"
            className="studio-btn sm"
            style={!studio?.settings.economyMode ? undefined : { marginLeft: "auto" }}
            onClick={() => run("/handoff edit")}
          >
            Hand off
          </button>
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
            <Logo width={32} alt="Tria" />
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
        <button title="New chat" disabled={loading || uploading} onClick={fresh}>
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
        <button title="Specialists" onClick={() => openModal("agents")}>
          <Users />
          {left && "Specialists"}
        </button>
        {left ? (
          <SidebarSections
            s={s}
            loading={loading}
            protectedTask={protectedTask}
            projects={projects}
            sessionCache={sessionCache}
            sessionMetaCache={sessionMetaCache}
            tasks={workers
              .filter(task => task !== current || task.state.busy || task.state.jobs || task.state.queued || task.pending)
              .map(task => ({
                id: task.stream.id,
                selected: task === current,
                name: taskName(task.state),
                scope: taskScope(task.state),
                key: task.state.sessionKeys?.[task.state.current],
                status: task.state.question ? "Needs input" : activeTask(task) ? "Running" : "Finished",
                unviewed: Boolean(task.unviewed),
                dismiss: () => {
                  task.unviewed = false;
                  if (task !== current && !activeTask(task)) {
                    stashDraft(task.state, task.draft);
                    release(task);
                  }
                  refreshTasks();
                },
                show: () => {
                  if (task !== current) activate(task);
                  else if (task.state.jobs && !task.state.busy) run("/tasks");
                },
              }))}
            onOpenProject={(path, i) => path ? navigate(path, i) : void open("folder")}
            onOpenChat={i => navigate("chat", i)}
            onResume={i => navigate(scope, i)}
            onDeleteSession={(i) => {
              // Only the worker's post-save session list may remove a chat.
              const key = s.sessionKeys?.[i];
              if (!key) return warn("Reopen Tria with the updated desktop worker to remove chats.");
              void post({ type: "deleteSession", index: i, key });
            }}
            onRemoveProject={(projPath, active) => {
              drafts.current.delete(projPath);
              lastDraft.current.delete(projPath);
              if (active && current) current.draft = "";
              setProjects((prev) => prev.filter((p) => p.path !== projPath));
              setSessionCache(({[projPath]: removed, ...rest}) => rest);
              setSessionMetaCache(({[projPath]: removed, ...rest}) => rest);
              if (active) void open("chat");
            }}
            onReveal={(projPath) =>
              void invoke("reveal_path", { path: projPath }).catch((e) =>
                warn(String(e)),
              )
            }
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
            disabled={s.current + 1 >= s.sessions.length}
            title="Older chat"
            onClick={() => navigate(scope, s.current + 1)}
          >
            <ArrowLeft />
          </button>
          <button
            disabled={s.current < 1}
            title="Newer chat"
            onClick={() => navigate(scope, s.current - 1)}
          >
            <ArrowRight />
          </button>
          <span>
            {(!s.local && s.name ? s.name + "　/　" : "") + title}
          </span>
          <i />
          {working && s.name && !s.demo && s.changes.length > 0 && (() => {
            const failed = s.changes.some((f) => f.verify === "failed");
            return (
              <>
                <button onClick={() => run("/preview")}>Preview</button>
                <button
                  onClick={() =>
                    failed
                      ? run("Fix the failed verification check and re-run /verify.")
                      : run("/verify")
                  }
                >
                  {failed ? "Fix & re-verify" : "Verify"}
                </button>
              </>
            );
          })()}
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
          {working && (s.changes.length > 0 || openFiles.length > 0) && !right && toggle}
          {working && !right && (
            <button
              title="Open side browser"
              onClick={() => {
                setRightTab("browser");
                panel(true);
              }}
            >
              Browser
            </button>
          )}
        </header>
        {waiting.length > 0 && <div className="task-alerts" role="status">
          {waiting.map(task => <button key={task.stream.id} disabled={loading}
            onClick={() => activate(task)}>
            <AlertCircle /><span>{taskName(task.state)} needs your input</span>
            <strong>Review</strong><ArrowRight />
          </button>)}
        </div>}
        {error && (
          <button className="red" onClick={() => warn("")}>
            {error}
            <X />
          </button>
        )}
        {!working ? (
          <div className="welcome">
            <img className="mountain" src={mountain} alt="" />
            <h1>
              <Logo width={38} alt="" />
              What are you working on?
            </h1>
            {composer}
            <button disabled={loading} onClick={() => open()}>
              <Folder />
              {s.local ? "Choose project" : s.name || "Choose project"}
              <ChevronDown />
            </button>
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
              {s.log.length > logLimit && (
                <button
                  type="button"
                  className="studio-btn sm"
                  style={{ alignSelf: "center", marginBottom: 8 }}
                  onClick={() => setLogLimit((n) => n + LOG_WINDOW)}
                >
                  Load earlier messages ({s.log.length - logLimit} more)
                </button>
              )}
              {s.log.slice(-logLimit).map((e, i) =>
                e.title === "You" ? (
                  <div key={i} style={{ display: "flex", flexDirection: "column", alignItems: "flex-end" }}>
                    <p>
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
                    <div style={{ display: "flex", gap: 6, marginTop: 2, opacity: 0.65 }}>
                      <button
                        type="button"
                        className="link"
                        style={{ fontSize: 11, display: "inline-flex", alignItems: "center", gap: 3 }}
                        title="Copy prompt"
                        onClick={() => copyText(e.body, i)}
                      >
                        {copiedIdx === i ? <Check style={{ width: 11, height: 11 }} /> : <Copy style={{ width: 11, height: 11 }} />}
                        {copiedIdx === i ? "Copied" : "Copy"}
                      </button>
                      {!s.demo && (
                        <button
                          type="button"
                          className="link"
                          style={{ fontSize: 11, display: "inline-flex", alignItems: "center", gap: 3 }}
                          title="Undo changes from a checkpoint"
                          disabled={!!s.busy}
                          onClick={() => run("/restore")}
                        >
                          <Undo2 style={{ width: 11, height: 11 }} />
                          Undo
                        </button>
                      )}
                    </div>
                  </div>
                ) : (() => {
                  const heading = entryTitle(e);
                  const isNotice =
                    !e.rich &&
                    !e.steps?.length &&
                    !e.summary &&
                    Boolean(e.title) &&
                    /^(Session budget|Antigravity session expired|Network dropped|Workflow stopped|Retry limit reached|Fail-fast pause|Skipped next step|API profile|Local-only privacy mode|Setup saved|Changes)$/i.test(
                      e.title,
                    );
                  if (isNotice) {
                    return (
                      <div
                        key={i}
                        style={{
                          fontSize: 12,
                          opacity: 0.65,
                          padding: "4px 2px",
                          display: "flex",
                          alignItems: "center",
                          gap: 6,
                        }}
                      >
                        <AlertCircle style={{ width: 13, height: 13, flexShrink: 0 }} />
                        <span>
                          <strong>{e.title}</strong>
                          {e.body ? ` · ${e.body}` : ""}
                        </span>
                      </div>
                    );
                  }
                  return (
                    <article key={i}>
                      <Logo width={38} alt="" />
                      {heading && <small>{heading}</small>}
                      <Activity steps={e.steps} verbose={prefs.verboseActivity} onOpenFile={openFile} />
                      {e.rich ? (
                        <Answer
                          text={e.body}
                          open={openFile}
                          openUrl={openUrl}
                          openMedia={openMedia}
                          localOnly={prefs.localOnly}
                        />
                      ) : (
                        <div className="body">{e.body}</div>
                      )}
                      {e.summary && <small>{e.summary}</small>}
                      <div style={{ display: "flex", gap: 8, marginTop: 4, opacity: 0.65 }}>
                        <button
                          type="button"
                          className="link"
                          style={{ fontSize: 11, display: "inline-flex", alignItems: "center", gap: 3 }}
                          title="Copy answer"
                          onClick={() => copyText(e.body, i)}
                        >
                          {copiedIdx === i ? <Check style={{ width: 11, height: 11 }} /> : <Copy style={{ width: 11, height: 11 }} />}
                          {copiedIdx === i ? "Copied" : "Copy"}
                        </button>
                        {!s.demo && (
                          <button
                            type="button"
                            className="link"
                            style={{
                              fontSize: 11,
                              display: "inline-flex",
                              alignItems: "center",
                              gap: 3,
                              color: dislikedIdx === i ? "var(--accent)" : undefined,
                            }}
                            title="Flag answer for your next prompt (~7 tokens, zero extra call)"
                            onClick={() => {
                              const next = dislikedIdx === i ? null : i;
                              setDislikedIdx(next);
                              pendingDislike.current = next !== null;
                            }}
                          >
                            <ThumbsDown style={{ width: 11, height: 11 }} />
                            {dislikedIdx === i ? "Flagged for next prompt" : "Dislike"}
                          </button>
                        )}
                      </div>
                    </article>
                  );
                })(),
              )}
              {s.busy && (
                <article>
                  <LoaderCircle className="spin" />
                  {s.busy}
                  <Activity steps={s.liveSteps} busy verbose={prefs.verboseActivity} onOpenFile={openFile} />
                  <div className="body">{s.live}</div>
                </article>
              )}
              {!s.busy && !s.demo && s.changes.length > 0 && (
                <FilesChangedCard files={s.changes} onOpenFile={openFile} />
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
                  key={String(current?.stream.id) + "-" + s.question.id}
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
      {working && right && (
        <Changes
          files={s.changes}
          run={run}
          demo={s.demo}
          close={() => {
            panel(false);
          }}
          locked={!!s.busy || s.mode === "plan"}
          revert={(path) => post({ type: "revert", path })}
          revertAll={() => post({ type: "revertAll" })}
          openFiles={openFiles}
          activeTab={rightTab}
          browserTarget={browserTarget}
          call={studioCall}
          isGitProject={!s.demo && !s.local && Boolean(s.path)}
          onSelectTab={(tab) => {
            setRightTab(tab);
            const item = openFiles.find((f) => f.path === tab);
            if (tab !== "changes" && tab !== "browser" && tab !== "git" && tab !== "db" && !item?.mediaUrl?.match(/^(?:data|https?):/i))
              refreshOpenFile(tab);
          }}
          onCloseFile={(closedPath) => {
            setOpenFiles((prev) => {
              const next = prev.filter((f) => f.path !== closedPath);
              if (rightTab === closedPath) {
                setRightTab(next.at(-1)?.path || "changes");
              }
              return next;
            });
          }}
          onOpenFile={openFile}
        />
      )}
      {modal && modal === "search" && (
        <div
          className="studio-backdrop"
          onClick={() => setModal(null)}
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              e.stopPropagation();
              setModal(null);
            }
          }}
        >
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
                        navigate(scope, x.i);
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
        <div
          className="studio-backdrop"
          onClick={() => setModal(null)}
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              e.stopPropagation();
              setModal(null);
            }
          }}
        >
          <div
            className="studio-loading-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="studio-loading-title"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="studio-header">
              <strong id="studio-loading-title" style={{ fontSize: 14, textTransform: "capitalize" }}>
                {modal === "agents" ? "Specialists" : modal}
              </strong>
              <i />
              <button
                type="button"
                autoFocus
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
          key={String(current?.stream.id) + "-" + s.question.id}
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
