export type Question = {
  active?: number;
  id: number | string;
  title: string;
  details?: string;
  items?: string[];
  free?: boolean;
  searchable?: boolean;
};
export type Step = { title: string; detail?: string; lines?: string[] };
export type Entry = {
  title: string;
  rich?: boolean;
  body: string;
  summary?: string;
  steps?: Step[];
  attachments?: string[];
};
export type Change = {
  reversible?: boolean;
  path: string;
  diff?: string;
  added?: number;
  removed?: number;
  task?: string;
  verify?: "passed" | "failed" | "stale" | "cancelled";
  secrets?: { label: string; preview: string }[];
  imageBefore?: string;
  imageAfter?: string;
};
export type State = {
  local?: boolean;
  path?: string;
  name: string;
  demo?: boolean;
  agent: string;
  mode: string;
  model?: string;
  effort?: string;
  log: Entry[];
  changes: Change[];
  busy: string;
  live: string;
  liveSteps: Step[];
  jobs?: number;
  queued: number;
  files: string[];
  attachments?:{id:string;type:string}[];
  sessions: string[];
  sentHistory?: string[];
  currentKey?: string;
  sessionKeys?: string[];
  sessionMeta?: { a: string; model: string }[];
  current: number;
  extras: string[];
  question?: Question | null;
  voiceStatus?: string;
  voiceFrame?: { started:number;language?:string; partial: string; levels: number[] };
  showFiles?: boolean;
};
export const empty: State = {
  name: "",
  agent: "",
  mode: "manual",
  log: [],
  changes: [],
  busy: "",
  live: "",
  liveSteps: [],
  queued: 0,
  files: [],
  sessions: [],
  current: -1,
  extras: [],
};
export type Message =
  | ({ type: "progress" } & Omit<State, "log" | "changes">)
  | ({ type: "state" } & State)
  | { type: "draft" | "error"; text: string }
  | { type: "offline"; detail?: string }
  | { type: "toggleFiles" | "close" }
  | { type: "ready"; name: string }
  | ({ type: "approval" } & Question)
  | { type: "stage"; title: string }
  | { type: "stream" | "turn" | "notice"; text: string }
  | { type: "activity"; step: Step }
  | { type: "idle" | "new" }
  | { type: "projectPath"; path: string; name: string }
  | { type: "studio"; data: unknown }
  | { type: "studioResult"; id: number; ok: boolean; data?: unknown; error?: string };
export function sample(s: State, e: Message): State {
  switch (e.type) {
    case "ready":
      return { ...empty, name: e.name, demo: true, agent: "demo" };
    case "new":
      return { ...empty, name: s.name, demo: true, agent: "demo" };
    case "stage":
      return { ...s, busy: e.title };
    case "approval":
      return { ...s, question: e };
    case "activity": {
      const { detail, lines } = e.step;
      const changes =
        detail && lines?.length
          ? [
              {
                path: detail,
                added: lines.filter((l) => l.startsWith("+")).length,
                removed: lines.filter((l) => l.startsWith("-")).length,
                diff: lines.join("\n"),
              },
            ]
          : s.changes;
      return { ...s, changes, liveSteps: [...s.liveSteps, e.step] };
    }
    case "turn":
    case "notice":
      return {
        ...s,
        live: "",
        liveSteps: [],
        log: [...s.log, { title: s.busy, body: e.text, steps: s.liveSteps }],
        changes: s.changes,
      };
    case "idle":
      return { ...s, busy: "", live: "", question: null };
    default:
      return s;
  }
}
