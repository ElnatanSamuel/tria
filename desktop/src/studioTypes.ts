export type StudioStep = {
  a?: string;
  model?: string;
  effort?: string;
  skill?: string;
  instruction: string;
  write: boolean;
  after?: string;
  retries?: number;
};

export type WorkflowItem = {
  name: string;
  steps: StudioStep[];
};

export type SpecialistItem = {
  name: string;
  step: StudioStep;
  resolved: { a: string; model: string; effort: string };
  note: string;
};

export type SkillItem = {
  name: string;
  path: string;
  source: "project" | "global" | "external";
  description: string;
};

export type ProviderItem = {
  id: string;
  label: string;
  installed: boolean;
  pkg: string;
  guide: string;
  available: boolean;
  route?: string;
};

export type RoleRoute = {
  a: string;
  model: string;
  effort: string;
};

export type StudioSettings = {
  agent: string;
  model: string;
  effort: string;
  mode: string;
  supportedModes: string[];
  modes: Record<string, string>;
  improve: "off" | "preview" | "always";
  pipelineSuggestions: boolean;
  economyMode: boolean;
  autoModel?: boolean;
  firstRun:boolean;
  tokenBudget: number;
  leanAgy: boolean;
  audioRouting: boolean;
  editor: string;
  installedEditors:string[];
  sessionApprovals:string[];
  voice:{selected:string;choices:{id:string;label:string;available:boolean}[]};
  rtk: boolean;
  approvals: string[];
  approvalsCount: number;
  ruleFiles: { name: string; exists: boolean }[];
  pins: string[];
  local: boolean;
  workspacePath?: string;
};

export type StudioSnapshot = {
  workflows: WorkflowItem[];
  specialists: SpecialistItem[];
  skills: SkillItem[];
  available: string[];
  providers: ProviderItem[];
  roles: Record<string, RoleRoute | null>;
  settings: StudioSettings;
  choices: Record<string, string>;
  efforts: Record<string, string>;
  recent: Record<string, string[]>;
  conditions: Record<string, string>;
  reserved: string[];
};

export type StudioCall = <T = unknown>(
  action: string,
  payload?: Record<string, unknown>,
) => Promise<T>;

export function nameError(
  raw: string,
  studio: StudioSnapshot,
  kind: "workflow" | "specialist",
  original = "",
): string {
  const name = raw.trim().replace(/^\//, "").toLowerCase();
  if (!name) return "Enter a slash command name.";
  if (!/^[a-z][a-z0-9-]{0,39}$/.test(name))
    return "Use lowercase letters, numbers or hyphens (start with a letter, max 40).";
  if (studio.reserved.includes(name)) return `/${name} is reserved by Tria.`;
  if (studio.skills.some((s) => s.name === name))
    return `/${name} is already used by a skill.`;
  if (kind === "workflow") {
    if (studio.specialists.some((s) => s.name === name))
      return `/${name} is already used by a specialist.`;
    if (name !== original && studio.workflows.some((w) => w.name === name))
      return `/${name} already exists.`;
  } else {
    if (studio.workflows.some((w) => w.name === name))
      return `/${name} is already used by a workflow.`;
    if (name !== original && studio.specialists.some((s) => s.name === name))
      return `/${name} already exists.`;
  }
  return "";
}
