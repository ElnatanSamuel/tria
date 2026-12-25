import { useEffect, useRef, useState } from "react";
import {
  ArrowLeft,
  ChevronRight,
  Clock3,
  ArrowDownAZ,
  MessagesSquare,
  Cpu,
  Boxes,
  X,
  Check,
  ChevronDown,
  Folder,
  FolderOpen,
  LoaderCircle,
  MoreHorizontal,
  Pin,
  PinOff,
  Plus,
  RotateCcw,
  SlidersHorizontal,
  Trash2,
} from "lucide-react";
import type { State } from "./state";
import { readJson, writeJson } from "./storage";

export type SavedProject = { name: string; path: string };
type MetaMap = Record<string, { a: string; model: string }[]>;
type PinMap = Record<string, boolean>;

const PIN_PROJ_KEY = "tria.pinnedProjects";
const PIN_CHAT_KEY = "tria.pinnedChats";
const ARCHIVE_PROJ_KEY = "tria.archivedProjects";

function readMap<T>(key: string): T {
  const raw = readJson<unknown>(key, {});
  return (raw && typeof raw === "object" ? raw : {}) as T;
}

const saveMap = writeJson;

export function SidebarSections({
  s,
  loading,
  projects,
  sessionCache,
  sessionMetaCache,
  onOpenProject,
  onOpenChat,
  onResume,
  onDeleteSession,
  onRemoveProject,
  onReveal,
  protectedTask,
  tasks,
}: {
  s: State;
  protectedTask: boolean;
  tasks: { id: number; selected: boolean; scope: string; key?: string; name: string; status: string; unviewed?: boolean; dismiss?: () => void; show: () => void }[];
  loading: boolean;
  projects: SavedProject[];
  sessionCache: Record<string, string[]>;
  sessionMetaCache: MetaMap;
  onOpenProject: (path?: string, resumeIndex?: number) => void;
  onOpenChat: (resumeIndex?: number) => void;
  onResume: (index: number) => void;
  onDeleteSession: (index: number) => void;
  onRemoveProject: (path: string, active: boolean) => void;
  onReveal: (path: string) => void;
}) {
  const [runningOpen, setRunningOpen] = useState(true);
  const [finishedOpen, setFinishedOpen] = useState(true);
  const [projectsOpen, setProjectsOpen] = useState(true);
  const [recentsOpen, setRecentsOpen] = useState(true);
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  const [pinnedProjects, setPinnedProjects] = useState<PinMap>(() =>
    readMap(PIN_PROJ_KEY),
  );
  const [pinnedChats, setPinnedChats] = useState<PinMap>(() =>
    readMap(PIN_CHAT_KEY),
  );
  const [archivedProjects, setArchivedProjects] = useState<PinMap>(() =>
    readMap(ARCHIVE_PROJ_KEY),
  );
  const [archivedOpen, setArchivedOpen] = useState(false);
  const toggleArchiveProject = (path: string) => {
    setArchivedProjects((prev) => {
      const next = { ...prev };
      if (next[path]) delete next[path];
      else next[path] = true;
      saveMap(ARCHIVE_PROJ_KEY, next);
      return next;
    });
    setMenu(null);
  };
  const [menu, setMenu] = useState<{
    key: string;
    top: number;
    left: number;
    up?: boolean;
  } | null>(null);
  const [filterOpen, setFilterOpen] = useState<{
    top: number;
    left: number;
  } | null>(null);
  const [detail, setDetail] = useState<"Provider" | "Model" | null>(null);
  const [sortBy, setSortBy] = useState<"recent" | "name" | "chats">("recent");
  const [pinnedFirst, setPinnedFirst] = useState(true);
  const [pinnedOnly, setPinnedOnly] = useState(false);
  const [filterProvider, setFilterProvider] = useState("");
  const [filterModel, setFilterModel] = useState("");
  const [scrolling, setScrolling] = useState(false);
  const scrollTimer = useRef<number | undefined>(undefined);

  const onListScroll = () => {
    setScrolling(true);
    window.clearTimeout(scrollTimer.current);
    scrollTimer.current = window.setTimeout(() => setScrolling(false), 180);
  };
  useEffect(() => () => window.clearTimeout(scrollTimer.current), []);

  const openMenuAt = (key: string, x: number, y: number, estH = 120) => {
    setFilterOpen(null);
    if (menu?.key === key) {
      setMenu(null);
      return;
    }
    const up = y + estH > window.innerHeight - 16;
    const left = Math.min(Math.max(8, x - 194), window.innerWidth - 210);
    setMenu({ key, top: up ? y : y + 4, left, up });
  };
  const openMenuFromBtn = (key: string, el: HTMLElement, estH = 120) => {
    const r = el.getBoundingClientRect();
    openMenuAt(key, r.right, r.bottom + 4, estH);
  };
  const toggleFilterMenu = (el: HTMLElement) => {
    setMenu(null);
    if (filterOpen) {
      setFilterOpen(null);
      return;
    }
    const r = el.getBoundingClientRect();
    setDetail(null);
    setFilterOpen({
      top: Math.max(8, Math.min(r.bottom + 4, window.innerHeight - 326)),
      left: Math.min(Math.max(8, r.right - 206), window.innerWidth - 216),
    });
  };
  const menuStyle = (m: {
    top: number;
    left: number;
    up?: boolean;
  }): React.CSSProperties =>
    m.up
      ? {
          position: "fixed",
          left: m.left,
          bottom: window.innerHeight - m.top + 8,
          top: "auto",
          right: "auto",
        }
      : { position: "fixed", left: m.left, top: m.top, right: "auto" };

  const PROVIDER_NAMES: Record<string, string> = {
    agy: "Antigravity",
    claude: "Claude Code",
    codex: "Codex",
    gemini: "Gemini",
    free: "Custom Gateway",
  };
  const hasFilters =
    sortBy !== "recent" ||
    !pinnedFirst ||
    pinnedOnly ||
    !!filterProvider ||
    !!filterModel;

  useEffect(() => {
    if (!menu && !filterOpen) return;
    const close = () => {
      setMenu(null);
      setFilterOpen(null);
    };
    const onDown = (e: MouseEvent) => {
      if (
        !(e.target instanceof Element) ||
        !e.target.closest(".sb-menu, .sb-more, .sb-head-actions")
      )
        close();
    };
    const popup = document.querySelector<HTMLElement>(".sb-menu");
    const trigger = document.activeElement;
    popup?.focus({ preventScroll: true });
    const onScroll = (e: Event) => {
      if (
        e.target instanceof Element &&
        e.target.closest(".sb-sections") &&
        !popup?.contains(e.target)
      )
        close();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        close();
        if (trigger instanceof HTMLElement)
          trigger.focus({ preventScroll: true });
      }
      if (e.key === "Tab") close();
      if (!popup || !["ArrowUp", "ArrowDown"].includes(e.key)) return;
      e.preventDefault();
      const items = Array.from(
        popup.querySelectorAll("button:enabled"),
      ) as HTMLButtonElement[];
      const i = items.indexOf(document.activeElement as HTMLButtonElement);
      const next =
        e.key === "ArrowDown" ? i + 1 : i <= 0 ? items.length - 1 : i - 1;
      items[next % items.length]?.focus();
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("mousedown", onDown);
    window.addEventListener("resize", close);
    window.addEventListener("scroll", onScroll, true);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("mousedown", onDown);
      window.removeEventListener("resize", close);
      window.removeEventListener("scroll", onScroll, true);
    };
  }, [menu, filterOpen]);

  const togglePinProject = (path: string) => {
    setPinnedProjects((prev) => {
      const next = { ...prev, [path]: !prev[path] };
      if (!next[path]) delete next[path];
      saveMap(PIN_PROJ_KEY, next);
      return next;
    });
    setMenu(null);
  };

  const togglePinChat = (scope: string, title: string) => {
    const key = `${scope}::${title}`;
    setPinnedChats((prev) => {
      const next = { ...prev, [key]: !prev[key] };
      if (!next[key]) delete next[key];
      saveMap(PIN_CHAT_KEY, next);
      return next;
    });
    setMenu(null);
  };

  const isChatPinned = (scope: string, title: string) =>
    Boolean(pinnedChats[`${scope}::${title}`]);

  const allMeta = [
    ...(s.sessionMeta || []),
    ...Object.values(sessionMetaCache).flat(),
  ];
  const allProviders = Array.from(
    new Set(allMeta.map((m) => m.a).filter(Boolean)),
  ).sort();
  const allModels = Array.from(
    new Set(
      allMeta
        .filter((m) => !filterProvider || m.a === filterProvider)
        .map((m) => m.model)
        .filter(Boolean),
    ),
  ).sort();

  const matchesFilter = (
    meta: { a: string; model: string } | undefined,
    pinned: boolean,
  ): boolean => {
    if (pinnedOnly && !pinned) return false;
    if (filterProvider && meta?.a !== filterProvider) return false;
    if (filterModel && meta?.model !== filterModel) return false;
    return true;
  };

  const orderChats = (
    scope: string,
    names: string[],
    metas: { a: string; model: string }[],
  ) =>
    names
      .map((name, i) => {
        const pinned = isChatPinned(scope, name);
        return { name, i, meta: metas[i], pinned };
      })
      .filter((x) => matchesFilter(x.meta, x.pinned))
      .sort((a, b) => {
        if (pinnedFirst && a.pinned !== b.pinned) return a.pinned ? -1 : 1;
        if (sortBy === "name") return a.name.localeCompare(b.name);
        return a.i - b.i;
      });

  const projectList = projects
    .slice()
    .filter((p) => {
      if (archivedProjects[p.path]) return false;
      if (!pinnedOnly && !filterProvider && !filterModel) return true;
      if (
        pinnedOnly &&
        pinnedProjects[p.path] &&
        !filterProvider &&
        !filterModel
      )
        return true;
      const active = !s.local && s.path === p.path;
      const names = active ? s.sessions : sessionCache[p.path] || [];
      const meta = active ? s.sessionMeta : sessionMetaCache[p.path];
      return names.some((name, i) =>
        matchesFilter(meta?.[i], isChatPinned(p.path, name)),
      );
    })
    .sort((a, b) => {
      if (pinnedFirst) {
        const ap = !!pinnedProjects[a.path];
        const bp = !!pinnedProjects[b.path];
        if (ap !== bp) return ap ? -1 : 1;
      }
      if (sortBy === "name") return a.name.localeCompare(b.name);
      if (sortBy === "chats") {
        const ac = (
          !s.local && s.path === a.path
            ? s.sessions
            : sessionCache[a.path] || []
        ).length;
        const bc = (
          !s.local && s.path === b.path
            ? s.sessions
            : sessionCache[b.path] || []
        ).length;
        return bc - ac;
      }
      return 0;
    });

  const recentsActive = s.local && !s.demo;
  const recentRows = orderChats(
    "chat",
    recentsActive ? s.sessions : sessionCache.chat || [],
    recentsActive ? s.sessionMeta || [] : sessionMetaCache.chat || [],
  );

  const clearFilters = () => {
    setPinnedOnly(false);
    setFilterProvider("");
    setFilterModel("");
    setFilterOpen(null);
  };
  const summary = [
    pinnedOnly && "Pinned",
    PROVIDER_NAMES[filterProvider] || filterProvider,
    filterModel,
  ]
    .filter(Boolean)
    .join(" · ");
  const providerView = detail === "Provider";
  const activeTasks = tasks.filter((task) => !(task.unviewed && task.status === "Finished"));
  const finishedTasks = tasks.filter((task) => task.unviewed && task.status === "Finished");
  const runningCount = activeTasks.length;
  const finishedCount = finishedTasks.length;
  const hasTaskSections = runningCount > 0 || finishedCount > 0;

  return (
    <div
      className={`sb-sections ${scrolling ? "scrolling" : ""}`}
      onScroll={onListScroll}
    >
      {runningCount > 0 && (
        <>
          <div className="sb-head">
            <button
              className="sb-head-toggle"
              aria-expanded={runningOpen}
              onClick={() => setRunningOpen(!runningOpen)}
            >
              <span>Tasks</span>
              <span className="sb-count">{runningCount}</span>
              <ChevronDown
                style={{ transform: runningOpen ? "" : "rotate(-90deg)" }}
              />
            </button>
          </div>
          {runningOpen && (
            <div className="sb-group sb-running">
              {activeTasks.map(task => (
                <div className="sb-row" key={task.id}>
                  <button
                    className="sb-proj-row"
                    aria-current={task.selected ? "true" : undefined}
                    disabled={loading}
                    onClick={task.show}
                  >
                    {task.status === "Running" ? <LoaderCircle className="spin sb-run-icon" /> :
                      task.status === "Finished" ? <Check className="sb-run-icon" /> :
                      <MessagesSquare className="sb-run-icon" />}
                    <span title={task.name}>{task.name}</span>
                    <small className="sb-run-status">{task.status}</small>
                  </button>
                </div>
              ))}
            </div>
          )}
        </>
      )}
      {finishedCount > 0 && (
        <>
          <div className={`sb-head ${runningCount > 0 ? "sb-head-recents" : ""}`}>
            <button
              className="sb-head-toggle"
              aria-expanded={finishedOpen}
              onClick={() => setFinishedOpen(!finishedOpen)}
            >
              <span>Finished</span>
              <span className="sb-count">{finishedCount}</span>
              <ChevronDown
                style={{ transform: finishedOpen ? "" : "rotate(-90deg)" }}
              />
            </button>
          </div>
          {finishedOpen && (
            <div className="sb-group sb-running">
              {finishedTasks.map(task => (
                <div className="sb-row" key={task.id}>
                  <button
                    className="sb-proj-row"
                    disabled={loading}
                    onClick={task.show}
                  >
                    <Check className="sb-run-icon" style={{ color: "#4ac93b" }} />
                    <span title={task.name}>{task.name}</span>
                    <small className="sb-run-status">Unread</small>
                  </button>
                  {task.dismiss && (
                    <button
                      type="button"
                      className="sb-icon-btn"
                      title="Mark as viewed"
                      aria-label={`Dismiss ${task.name}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        task.dismiss?.();
                      }}
                    >
                      <X />
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
        </>
      )}
      <div className={`sb-head ${hasTaskSections ? "sb-head-recents" : ""}`}>
        <button
          className="sb-head-toggle"
          aria-expanded={projectsOpen}
          onClick={() => setProjectsOpen(!projectsOpen)}
        >
          <span>Projects</span>
          <ChevronDown
            style={{ transform: projectsOpen ? "" : "rotate(-90deg)" }}
          />
        </button>
        <div className="sb-head-actions">
          <button
            className={`sb-icon-btn ${hasFilters ? "active" : ""}`}
            title="Sort and filter"
            aria-label="Sort and filter"
            aria-expanded={!!filterOpen}
            onClick={(e) => toggleFilterMenu(e.currentTarget)}
          >
            <SlidersHorizontal />
            {hasFilters && <i className="sb-dot" />}
          </button>
          <button
            className="sb-icon-btn"
            title="Open project"
            aria-label="Open project"
            disabled={loading}
            onClick={() => onOpenProject()}
          >
            <Plus />
          </button>
        </div>
        {filterOpen && (
          <div
            tabIndex={-1}
            className="sb-menu sb-filter-menu"
            style={{
              ...menuStyle(filterOpen),
              maxHeight: Math.min(346, window.innerHeight - filterOpen.top - 8),
            }}
          >
            {detail ? (
              <>
                <button onClick={() => setDetail(null)}>
                  <ArrowLeft />
                  {detail}
                </button>
                <div className="sb-menu-sep" />
                {["", ...(providerView ? allProviders : allModels)].map(
                  (value) => {
                    const label = !value
                      ? "All " + detail.toLowerCase() + "s"
                      : providerView
                        ? PROVIDER_NAMES[value] || value
                        : value;
                    return (
                      <button
                        key={value}
                        title={label}
                        aria-pressed={
                          (providerView ? filterProvider : filterModel) ===
                          value
                        }
                        onClick={() => {
                          if (providerView) {
                            if (value !== filterProvider) setFilterModel("");
                            setFilterProvider(value);
                          } else setFilterModel(value);
                          setFilterOpen(null);
                        }}
                      >
                        <span>{label}</span>
                        <Check className="sb-check" />
                      </button>
                    );
                  },
                )}
              </>
            ) : (
              <>
                <div className="sb-menu-label">Sort by</div>
                {(
                  [
                    ["recent", "Last updated", Clock3],
                    ["name", "Name", ArrowDownAZ],
                    ["chats", "Most chats", MessagesSquare],
                  ] as const
                ).map(([id, label, Icon]) => (
                  <button
                    key={id}
                    aria-pressed={sortBy === id}
                    onClick={() => {
                      setSortBy(id);
                      setFilterOpen(null);
                    }}
                  >
                    <Icon />
                    {label}
                    <Check className="sb-check" />
                  </button>
                ))}
                <div className="sb-menu-sep" />
                <button
                  aria-pressed={pinnedFirst}
                  onClick={() => setPinnedFirst((v) => !v)}
                >
                  <Pin />
                  Pinned first
                  <Check className="sb-check" />
                </button>
                <button
                  aria-pressed={pinnedOnly}
                  onClick={() => {
                    setPinnedOnly((v) => !v);
                    setFilterOpen(null);
                  }}
                >
                  <SlidersHorizontal />
                  Pinned only
                  <Check className="sb-check" />
                </button>
                <div className="sb-menu-sep" />
                {(
                  [
                    [
                      "Provider",
                      PROVIDER_NAMES[filterProvider] || filterProvider,
                      allProviders,
                      Boxes,
                    ],
                    ["Model", filterModel, allModels, Cpu],
                  ] as const
                ).map(([label, value, options, Icon]) => (
                  <button
                    key={label}
                    disabled={!options.length}
                    onClick={(e) => {
                      e.currentTarget.parentElement?.focus({
                        preventScroll: true,
                      });
                      setDetail(label);
                    }}
                  >
                    <Icon />
                    {label}
                    <span className="sb-value">{value || "All"}</span>
                    <ChevronRight />
                  </button>
                ))}
                {hasFilters && (
                  <>
                    <div className="sb-menu-sep" />
                    <button
                      onClick={() => {
                        setSortBy("recent");
                        setPinnedFirst(true);
                        clearFilters();
                      }}
                    >
                      <RotateCcw />
                      Reset view
                    </button>
                  </>
                )}
              </>
            )}
          </div>
        )}
      </div>
      {summary && (
        <button
          className="sb-clear"
          aria-label="Clear filters"
          title={summary}
          onClick={clearFilters}
        >
          <span>{summary}</span>
          <X />
        </button>
      )}
      {projectsOpen && (
        <div className="sb-group">
          {s.demo && (
            <div className="sb-proj">
              <button className="sb-proj-row">
                <Folder />
                <span>{s.name}</span>
              </button>
              <div className="sb-chats">
                <button className="sb-chat selected">
                  <span>Sample workflow</span>
                </button>
              </div>
            </div>
          )}
          {projectList.map((proj) => {
            const active =
              !s.local &&
              !s.demo &&
              (s.path ? s.path === proj.path : s.name === proj.name);
            const rows = orderChats(
              proj.path,
              active ? s.sessions : sessionCache[proj.path] || [],
              active ? s.sessionMeta || [] : sessionMetaCache[proj.path] || [],
            );
            const isPinned = !!pinnedProjects[proj.path];
            const isCollapsed = !!collapsed[proj.path];
            const pKey = `p:${proj.path}`;
            return (
              <div key={proj.path} className="sb-proj">
                <div
                  className="sb-row"
                  onContextMenu={(e) => {
                    e.preventDefault();
                    openMenuAt(pKey, e.clientX, e.clientY, 120);
                  }}
                >
                  <button
                    className={`sb-proj-row ${active ? "active" : ""}`}
                    disabled={loading}
                    onClick={() =>
                      active
                        ? setCollapsed((prev) => ({
                            ...prev,
                            [proj.path]: !prev[proj.path],
                          }))
                        : onOpenProject(proj.path)
                    }
                  >
                    <Folder />
                    <span title={proj.path}>{proj.name}</span>
                    {isPinned && <Pin className="sb-pin-dot" />}
                  </button>
                  <button
                    className="sb-more"
                    aria-label={`More options for ${proj.name}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      openMenuFromBtn(pKey, e.currentTarget, 120);
                    }}
                  >
                    <MoreHorizontal />
                  </button>
                  {menu?.key === pKey && (
                    <div
                      tabIndex={-1}
                      className="sb-menu"
                      style={menuStyle(menu)}
                    >
                      <button onClick={() => togglePinProject(proj.path)}>
                        {isPinned ? <PinOff /> : <Pin />}
                        {isPinned ? "Unpin" : "Pin"}
                      </button>
                      <button onClick={() => toggleArchiveProject(proj.path)}>
                        <Folder />
                        Archive
                      </button>
                      <button
                        onClick={() => {
                          setMenu(null);
                          onReveal(proj.path);
                        }}
                      >
                        <FolderOpen />
                        Reveal in Finder
                      </button>
                      <button
                        className="danger"
                        disabled={loading || background.some(t => t.scope === proj.path) || (active && protectedTask)}
                        onClick={() => {
                          setMenu(null);
                          onRemoveProject(proj.path, active);
                        }}
                      >
                        <Trash2 />
                        Remove from sidebar
                      </button>
                    </div>
                  )}
                </div>
                {!isCollapsed && rows.length > 0 && (
                  <div className="sb-chats">
                    {rows.map(({ name, i, pinned }) => {
                      const cKey = `c:${proj.path}:${i}`;
                      return (
                        <div
                          key={`${proj.path}-${i}`}
                          className="sb-row"
                          onContextMenu={(e) => {
                            e.preventDefault();
                            openMenuAt(cKey, e.clientX, e.clientY, 84);
                          }}
                        >
                          <button
                            disabled={loading}
                            className={`sb-chat ${(active && i === s.current) ? "selected" : ""}`}
                            onClick={() =>
                              active ? onResume(i) : onOpenProject(proj.path, i)
                            }
                          >
                            <span title={name}>{name}</span>
                            {pinned && <Pin className="sb-pin-dot" />}
                          </button>
                          <button
                            className="sb-more"
                            aria-label={`More options for ${name}`}
                            onClick={(e) => {
                              e.stopPropagation();
                              openMenuFromBtn(cKey, e.currentTarget, 84);
                            }}
                          >
                            <MoreHorizontal />
                          </button>
                          {menu?.key === cKey && (
                            <div
                              tabIndex={-1}
                              className="sb-menu"
                              style={menuStyle(menu)}
                            >
                              <button
                                onClick={() => togglePinChat(proj.path, name)}
                              >
                                {pinned ? <PinOff /> : <Pin />}
                                {pinned ? "Unpin" : "Pin"}
                              </button>
                              {active && (
                                <button
                                  className="danger"
                                  disabled={loading || protectedTask || background.some(t => t.scope === (s.local ? "chat" : s.path) && t.key === s.sessionKeys?.[i])}
                                  onClick={() => {
                                    setMenu(null);
                                    onDeleteSession(i);
                                  }}
                                >
                                  <Trash2 />
                                  Delete chat
                                </button>
                              )}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}
          {!s.demo &&
            !projectList.length &&
            (summary ? (
              <div className="sb-empty">No matching projects</div>
            ) : (
              <button className="sb-proj-row" onClick={() => onOpenProject()}>
                <FolderOpen />
                <span>Open folder</span>
              </button>
            ))}
        </div>
      )}

      <div className="sb-head sb-head-recents">
        <button
          className="sb-head-toggle"
          aria-expanded={recentsOpen}
          onClick={() => setRecentsOpen(!recentsOpen)}
        >
          <span>Recents</span>
          <ChevronDown
            style={{ transform: recentsOpen ? "" : "rotate(-90deg)" }}
          />
        </button>
      </div>

      {recentsOpen && (
        <div className="sb-group">
          {recentRows.length ? (
            recentRows.map(({ name, i, pinned }) => {
              const rKey = `r:${i}`;
              return (
                <div
                  key={`recent-${i}`}
                  className="sb-row"
                  onContextMenu={(e) => {
                    e.preventDefault();
                    openMenuAt(rKey, e.clientX, e.clientY, 84);
                  }}
                >
                  <button
                    disabled={loading}
                    className={`sb-chat sb-recent ${(recentsActive && i === s.current) ? "selected" : ""}`}
                    onClick={() =>
                      recentsActive ? onResume(i) : onOpenChat(i)
                    }
                  >
                    <span title={name}>{name}</span>
                    {pinned && <Pin className="sb-pin-dot" />}
                  </button>
                  <button
                    className="sb-more"
                    aria-label={`More options for ${name}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      openMenuFromBtn(rKey, e.currentTarget, 84);
                    }}
                  >
                    <MoreHorizontal />
                  </button>
                  {menu?.key === rKey && (
                    <div
                      tabIndex={-1}
                      className="sb-menu"
                      style={menuStyle(menu)}
                    >
                      <button onClick={() => togglePinChat("chat", name)}>
                        {pinned ? <PinOff /> : <Pin />}
                        {pinned ? "Unpin" : "Pin"}
                      </button>
                      {recentsActive && (
                        <button
                          className="danger"
                          disabled={loading || protectedTask || background.some(t => t.scope === (s.local ? "chat" : s.path) && t.key === s.sessionKeys?.[i])}
                          onClick={() => {
                            setMenu(null);
                            onDeleteSession(i);
                          }}
                        >
                          <Trash2 />
                          Delete chat
                        </button>
                      )}
                    </div>
                  )}
                </div>
              );
            })
          ) : summary ? (
            <div className="sb-empty">No matching chats</div>
          ) : (
            !recentsActive && (
              <button
                className="sb-chat sb-recent"
                disabled={loading}
                onClick={() => onOpenChat()}
              >
                <span>Recent chats</span>
              </button>
            )
          )}
        </div>
      )}
      {(() => {
        const archivedList = projects.filter((p) => archivedProjects[p.path]);
        if (!archivedList.length) return null;
        return (
          <div style={{ marginTop: 8 }}>
            <button
              className="sb-section-btn"
              onClick={() => setArchivedOpen((v) => !v)}
              aria-expanded={archivedOpen}
            >
              <ChevronRight className={`sb-arrow ${archivedOpen ? "open" : ""}`} />
              <span>Archived ({archivedList.length})</span>
            </button>
            {archivedOpen &&
              archivedList.map((proj) => (
                <div key={proj.path} className="sb-row" style={{ opacity: 0.72 }}>
                  <button
                    className="sb-chat"
                    style={{ flex: 1 }}
                    onClick={() => onOpenProject(proj.path)}
                  >
                    <Folder />
                    <span>{proj.name}</span>
                  </button>
                  <button
                    className="sb-more"
                    title="Unarchive"
                    onClick={() => toggleArchiveProject(proj.path)}
                  >
                    <RotateCcw />
                  </button>
                </div>
              ))}
          </div>
        );
      })()}
    </div>
  );
}
