import { useEffect, useRef, useState } from "react";
import {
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

export type SavedProject = { name: string; path: string };
type MetaMap = Record<string, { a: string; model: string }[]>;
type PinMap = Record<string, boolean>;

const PIN_PROJ_KEY = "tria.pinnedProjects";
const PIN_CHAT_KEY = "tria.pinnedChats";

function readMap<T>(key: string): T {
  try {
    const raw = JSON.parse(localStorage.getItem(key) || "{}");
    return (raw && typeof raw === "object" ? raw : {}) as T;
  } catch {
    return {} as T;
  }
}

function saveMap(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {}
}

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
  onShowTasks,
}: {
  s: State;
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
  onShowTasks: () => void;
}) {
  const [runningOpen, setRunningOpen] = useState(true);
  const [projectsOpen, setProjectsOpen] = useState(true);
  const [recentsOpen, setRecentsOpen] = useState(true);
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  const [pinnedProjects, setPinnedProjects] = useState<PinMap>(() =>
    readMap(PIN_PROJ_KEY),
  );
  const [pinnedChats, setPinnedChats] = useState<PinMap>(() =>
    readMap(PIN_CHAT_KEY),
  );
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
  const [sortBy, setSortBy] = useState<"recent" | "name" | "chats">("recent");
  const [pinnedFirst, setPinnedFirst] = useState(true);
  const [pinnedOnly, setPinnedOnly] = useState(false);
  const [filterProvider, setFilterProvider] = useState("");
  const [filterModel, setFilterModel] = useState("");
  const [scrolling, setScrolling] = useState(false);
  const scrollTimer = useRef<number | undefined>(undefined);
  const rootRef = useRef<HTMLDivElement>(null);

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
    const left = Math.min(Math.max(8, x - 160), window.innerWidth - 180);
    setMenu({ key, top: up ? y : y, left, up });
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
    setFilterOpen({
      top: r.bottom + 4,
      left: Math.min(Math.max(8, r.right - 206), window.innerWidth - 216),
    });
  };
  const menuStyle = (m: { top: number; left: number; up?: boolean }): React.CSSProperties =>
    m.up
      ? { position: "fixed", left: m.left, bottom: window.innerHeight - m.top + 8, top: "auto", right: "auto" }
      : { position: "fixed", left: m.left, top: m.top, right: "auto" };

  const PROVIDER_NAMES: Record<string, string> = {
    agy: "Antigravity",
    claude: "Claude Code",
    codex: "Codex",
    gemini: "Gemini",
    free: "Custom Gateway",
  };
  const hasFilters =
    sortBy !== "recent" || !pinnedFirst || pinnedOnly || !!filterProvider || !!filterModel;

  useEffect(() => {
    if (!menu && !filterOpen) return;
    const close = () => {
      setMenu(null);
      setFilterOpen(null);
    };
    const onDown = (e: MouseEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) close();
    };
    window.addEventListener("mousedown", onDown);
    window.addEventListener("resize", close);
    window.addEventListener("scroll", close, true);
    return () => {
      window.removeEventListener("mousedown", onDown);
      window.removeEventListener("resize", close);
      window.removeEventListener("scroll", close, true);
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

  const projectList = (
    projects.length
      ? projects
      : !s.local && !s.demo && s.name
        ? [{ name: s.name, path: s.path || s.name }]
        : []
  )
    .slice()
    .filter((p) => !pinnedOnly || !!pinnedProjects[p.path])
    .sort((a, b) => {
      if (pinnedFirst) {
        const ap = !!pinnedProjects[a.path];
        const bp = !!pinnedProjects[b.path];
        if (ap !== bp) return ap ? -1 : 1;
      }
      if (sortBy === "name") return a.name.localeCompare(b.name);
      if (sortBy === "chats") {
        const ac = (!s.local && s.path === a.path ? s.sessions : sessionCache[a.path] || []).length;
        const bc = (!s.local && s.path === b.path ? s.sessions : sessionCache[b.path] || []).length;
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

  const runningCount = (s.busy ? 1 : 0) + (s.jobs || 0);
  const runningTitle = s.local
    ? s.sessions[s.current] || "Active chat"
    : s.name || "Active project";

  return (
    <div
      className={`sb-sections ${scrolling ? "scrolling" : ""}`}
      ref={rootRef}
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
              <span>Running</span>
              <span className="sb-count">{runningCount}</span>
              <ChevronDown
                style={{ transform: runningOpen ? "" : "rotate(-90deg)" }}
              />
            </button>
          </div>
          {runningOpen && (
            <div className="sb-group sb-running">
              {s.busy && (
                <div className="sb-row">
                  <button
                    className="sb-proj-row active"
                    onClick={() => onResume(s.current)}
                  >
                    <LoaderCircle className="spin sb-run-icon" />
                    <span title={`${runningTitle} · ${s.busy}`}>
                      {runningTitle}
                    </span>
                    <small className="sb-run-status">{s.busy}</small>
                  </button>
                </div>
              )}
              {(s.jobs || 0) > 0 && (
                <div className="sb-row">
                  <button className="sb-proj-row" onClick={onShowTasks}>
                    <LoaderCircle className="spin sb-run-icon" />
                    <span>
                      {s.jobs} background {s.jobs === 1 ? "task" : "tasks"}
                    </span>
                  </button>
                </div>
              )}
            </div>
          )}
        </>
      )}
      <div className={`sb-head ${runningCount > 0 ? "sb-head-recents" : ""}`}>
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
          <div className="sb-menu sb-filter-menu" style={menuStyle(filterOpen)}>
            <div className="sb-menu-label">Sort by</div>
            {(
              [
                ["recent", "Last updated"],
                ["name", "Name (A–Z)"],
                ["chats", "Most chats"],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                className={sortBy === id ? "active" : ""}
                onClick={() => setSortBy(id)}
              >
                <span>{label}</span>
                {sortBy === id && <Check className="sb-check" />}
              </button>
            ))}
            <div className="sb-menu-sep" />
            <div className="sb-menu-label">Show</div>
            <button
              className={pinnedFirst ? "active" : ""}
              onClick={() => setPinnedFirst((v) => !v)}
            >
              <span>Pinned first</span>
              {pinnedFirst && <Check className="sb-check" />}
            </button>
            <button
              className={pinnedOnly ? "active" : ""}
              onClick={() => setPinnedOnly((v) => !v)}
            >
              <span>Pinned only</span>
              {pinnedOnly && <Check className="sb-check" />}
            </button>
            {allProviders.length > 0 && (
              <>
                <div className="sb-menu-sep" />
                <div className="sb-menu-label">Provider</div>
                <button
                  className={!filterProvider ? "active" : ""}
                  onClick={() => {
                    setFilterProvider("");
                    setFilterModel("");
                  }}
                >
                  <span>All providers</span>
                  {!filterProvider && <Check className="sb-check" />}
                </button>
                {allProviders.map((id) => (
                  <button
                    key={id}
                    className={filterProvider === id ? "active" : ""}
                    onClick={() => {
                      setFilterProvider(id);
                      setFilterModel("");
                    }}
                  >
                    <span>{PROVIDER_NAMES[id] || id}</span>
                    {filterProvider === id && <Check className="sb-check" />}
                  </button>
                ))}
              </>
            )}
            {allModels.length > 0 && (
              <>
                <div className="sb-menu-sep" />
                <div className="sb-menu-label">Model</div>
                <button
                  className={!filterModel ? "active" : ""}
                  onClick={() => setFilterModel("")}
                >
                  <span>All models</span>
                  {!filterModel && <Check className="sb-check" />}
                </button>
                {allModels.map((m) => (
                  <button
                    key={m}
                    className={filterModel === m ? "active" : ""}
                    onClick={() => setFilterModel(m)}
                  >
                    <span title={m}>{m}</span>
                    {filterModel === m && <Check className="sb-check" />}
                  </button>
                ))}
              </>
            )}
            {hasFilters && (
              <>
                <div className="sb-menu-sep" />
                <button
                  onClick={() => {
                    setSortBy("recent");
                    setPinnedFirst(true);
                    setPinnedOnly(false);
                    setFilterProvider("");
                    setFilterModel("");
                  }}
                >
                  <RotateCcw />
                  <span>Reset</span>
                </button>
              </>
            )}
          </div>
        )}
      </div>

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
              active
                ? s.sessionMeta || []
                : sessionMetaCache[proj.path] || [],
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
                    <div className="sb-menu" style={menuStyle(menu)}>
                      <button onClick={() => togglePinProject(proj.path)}>
                        {isPinned ? <PinOff /> : <Pin />}
                        {isPinned ? "Unpin" : "Pin"}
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
                        onClick={() => {
                          setMenu(null);
                          onRemoveProject(proj.path, active);
                        }}
                      >
                        <Trash2 />
                        Remove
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
                            disabled={loading || (active && !!s.busy)}
                            className={`sb-chat ${active && i === s.current ? "selected" : ""}`}
                            onClick={() =>
                              active
                                ? onResume(i)
                                : onOpenProject(proj.path, i)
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
                            <div className="sb-menu" style={menuStyle(menu)}>
                              <button
                                onClick={() => togglePinChat(proj.path, name)}
                              >
                                {pinned ? <PinOff /> : <Pin />}
                                {pinned ? "Unpin" : "Pin"}
                              </button>
                              {active && (
                                <button
                                  className="danger"
                                  disabled={!!s.busy}
                                  onClick={() => {
                                    setMenu(null);
                                    onDeleteSession(i);
                                  }}
                                >
                                  <Trash2 />
                                  Remove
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
          {!s.demo && !projectList.length && (
            <button className="sb-proj-row" onClick={() => onOpenProject()}>
              <FolderOpen />
              <span>Open folder</span>
            </button>
          )}
        </div>
      )}

      <div className="sb-head sb-head-recents">
        <button
          className="sb-head-toggle"
          aria-expanded={recentsOpen}
          onClick={() => setRecentsOpen(!recentsOpen)}
        >
          <span>Recents</span>
          {!recentsOpen && (
            <ChevronDown style={{ transform: "rotate(-90deg)" }} />
          )}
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
                    disabled={loading || (recentsActive && !!s.busy)}
                    className={`sb-chat sb-recent ${recentsActive && i === s.current ? "selected" : ""}`}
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
                    <div className="sb-menu" style={menuStyle(menu)}>
                      <button onClick={() => togglePinChat("chat", name)}>
                        {pinned ? <PinOff /> : <Pin />}
                        {pinned ? "Unpin" : "Pin"}
                      </button>
                      {recentsActive && (
                        <button
                          className="danger"
                          disabled={!!s.busy}
                          onClick={() => {
                            setMenu(null);
                            onDeleteSession(i);
                          }}
                        >
                          <Trash2 />
                          Remove
                        </button>
                      )}
                    </div>
                  )}
                </div>
              );
            })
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
    </div>
  );
}
