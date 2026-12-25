import { configureApi, apiInfo, disconnectApi } from "../agents/api.mjs";
import {rtkConnections} from "./rtk-status.mjs";
import { authState, logoutProvider } from "../agents/auth-state.mjs";
import { isLocalEndpoint, PROVIDER_TEMPLATES, validateBaseUrl } from "../agents/registry.mjs";
import {
  listProfiles,
  saveProfile,
  deleteProfile,
  setProfileSecret,
  getProfileSecret,
} from "../core/keychain.mjs";
import { fetchOpenRouterUsage } from "../core/provider-usage.mjs";
import { refreshProviders } from "../agents/engines.mjs";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { conditions, conditionFields } from "../core/conditions.mjs";
import { exportWorkflow, parseWorkflowImport } from "../core/flow-store.mjs";
import {
  commands,
  settingsCommands,
  roles,
  rules,
  mcp,
  mcpArgs,
  readDoc,
} from "../core/tools.mjs";
import {
  policy,
  exclusionSettings,
  ignoreHeader,
  policyFile,
} from "../core/project.mjs";
import { doctor, testMcp, probeEndpoint } from "../core/diagnostics.mjs";
import {
  quotaGroups,
  usageReport,
  promptSavings,
  usageSummary,
  providerUsage,
  totals,
  tokens,
  spent,
} from "../core/usage.mjs";
import { modes, supported } from "../agents/interaction.mjs";
import { effortKey, levels, savedEffort } from "../agents/effort.mjs";
import { agents, models, exec, quotaData } from "../agents/engines.mjs";
import { claudeRoute, gatewayConfigured } from "../agents/profiles.mjs";
import { providers } from "../agents/providers.mjs";
import { execTool, resolveTool } from "../core/process.mjs";
import { reservedWords, validName } from "./workflows.mjs";

import { detectEditors } from "./editors.mjs";
import { writeAtomic } from "../agents/manual.mjs";
import { openTerminal } from "./desktop.mjs";
import {
  detectDatabases,
  inspectDbSchema,
  runDbQuery,
  testLocalEndpoint,
} from "../core/db-ops.mjs";
import {
  ciStatus,
  detectDeployTargets,
  gitBranches,
  gitCreatePr,
  gitMergeBranch,
  gitPrePrFiles,
  gitPrReadiness,
  gitPruneWorktrees,
  gitPush,
  gitSafeCommit,
  gitStatusTree,
  gitSwitchBranch,
  gitSyncMain,
  gitWorktreeAdd,
  gitWorktreeRemove,
  writeCiWorkflow,
  writeDeployWorkflow,
} from "../core/git-ops.mjs";
import {
  DEPLOY_SERVICES,
  connectedDeployAccounts,
  recentDeployments,
  runDeploy,
} from "../core/deploy.mjs";
export function voiceOptions(db) {
  const choices = [
    { id: "en", label: "Whisper · English", engine: "whisper" },
    { id: "am", label: "Whisper · አማርኛ (Amharic)", engine: "whisper" },
    ...(process.platform === "darwin"
      ? [{ id: "apple", label: "Apple · Mac system language", engine: "apple" }]
      : []),
  ].map((item) => ({
    ...item,
    available: item.engine === "apple" || !!whisperConfig(item.id),
  }));
  const selected =
    process.platform === "darwin" && db.voiceEngine === "apple"
      ? "apple"
      : db.voiceLanguage ||
        process.env.TRIA_WHISPER_LANGUAGE ||
        (whisperConfig() || process.platform !== "darwin" ? "en" : "apple");
  return { choices, selected };
}
export function setAgyContext(db, session, minimal) {
  if (Boolean(db.leanAgy) === minimal) return;
  db.leanAgy = minimal;
  for (const key of Object.keys(session.native || {}))
    if (key.startsWith('["agy",')) delete session.native[key];
}
function skillEntries(loadedSkills) {
  const cwd = path.resolve(process.cwd());
  const home = path.resolve(os.homedir());
  const list = [];
  for (const [name, file] of [...loadedSkills.entries()].sort((a, b) =>
    a[0].localeCompare(b[0]),
  )) {
    const resolved = path.resolve(file);
    const source = resolved.startsWith(cwd + path.sep)
      ? "project"
      : resolved.startsWith(home + path.sep)
        ? "global"
        : "external";
    let description = "";
    try {
      const text = fs.readFileSync(file, "utf8").slice(0, 2000);
      const fm = text.match(/^---\r?\n([\s\S]*?)\r?\n---/);
      const desc = fm?.[1]?.match(/^description:\s*(.+)$/m)?.[1]?.trim();
      description = desc
        ? desc.replace(/^["']|["']$/g, "")
        : text
            .replace(/^---[\s\S]*?---\s*/, "")
            .split(/\r?\n/)
            .map((l) => l.replace(/^#+\s*/, "").trim())
            .find(Boolean) || "";
    } catch {}
    list.push({
      name,
      path: file,
      source,
      description: description.slice(0, 220),
    });
  }
  return list;
}

function pinned(session) {
  if (
    Array.isArray(session?.pins) &&
    session.pins.join("\n\n") === session.notes
  )
    return session.pins;
  return session?.notes ? [session.notes] : [];
}
const modelLists=new Map();
export function desktopModels(agent){
  const before=modelLists.get(agent);
  if(before&&Date.now()-before.at<120000)return before.request;
  const request=models(agent);
  modelLists.set(agent,{at:Date.now(),request});
  request.catch(()=>{if(modelLists.get(agent)?.request===request)modelLists.delete(agent)});
  return request;
}
export function studioSnapshot({
  db,
  library,
  agent,
  access,
  session,
  loadedSkills,
  installed,
  rtk,
  local,
  permissionGuard,
}) {
  const installedEditors = detectEditors();
  const gw = gatewayConfigured();
  const available = installed.filter((a) => a !== "free" || gw);
  const model = db.choices[agent] || "";
  const effort = savedEffort(db, agent, model);
  const flows = Object.entries(db.flows || {}).map(([name, steps]) => ({
    name,
    steps: structuredClone(steps),
  }));
  const specialists = Object.entries(library.flows || {})
    .filter(
      ([name, steps]) =>
        validName(name, loadedSkills) &&
        !Object.hasOwn(db.flows, name) &&
        steps[0],
    )
    .map(([name, steps]) => {
      const step = structuredClone(steps[0]);
      const effAgent = step.a || agent;
      const effModel = step.a ? step.model || "" : db.choices[effAgent] || "";
      const effEffort = step.a
        ? step.effort || ""
        : savedEffort(db, effAgent, effModel);
      return {
        name,
        step,
        resolved: { a: effAgent, model: effModel, effort: effEffort },
        note: db.agentNotes?.[name] || "",
      };
    });
  const providerList = [
    ...Object.entries(providers).map(([id, meta]) => ({
      id,
      label: meta.label,
      installed: installed.includes(id),
      pkg: meta.pkg || "",
      guide: meta.guide || "",
      available: available.includes(id),
    })),
    ...(apiInfo() ? [{ id:"api", label:"Chat Completions", installed:true, available:true, pkg:"",guide:"",route:apiInfo().host }] : []),
    {
      id: "free",
      label: "Custom Gateway",
      installed: installed.includes("free"),
      pkg: "",
      guide: "",
      available: available.includes("free"),
      route: gw ? claudeRoute() : "",
    },
  ];
  return {
    workflows: flows,
    specialists,
    skills: skillEntries(loadedSkills),
    available,
    providers: providerList,
    roles: Object.fromEntries(roles.map((r) => [r, db.roles?.[r] || null])),
    settings: {
      agent,
      firstRun: !db.lastAgent && !Object.keys(db.choices).length && !db.sessions.length,
      model,
      effort,
      mode: access,
      supportedModes: supported(agent),
      modes,
      improve: db.improve || "off",
      pipelineSuggestions: db.pipelineSuggestions !== false,
      economyMode: Boolean(db.economyMode),
      autoModel: Boolean(db.autoModel),
      tokenBudget: db.tokenBudget || 0,
      leanAgy: Boolean(db.leanAgy),
      audioRouting: Boolean(db.audioRouting),
      editor: installedEditors.includes(db.editor) ? db.editor : "auto",
      installedEditors,
      voice: voiceOptions(db),
      sessionApprovals: permissionGuard.list().session,
      rtk: Boolean(rtk),
      approvals: Array.isArray(db.approvals) ? [...db.approvals] : [],
      approvalsCount: Array.isArray(db.approvals) ? db.approvals.length : 0,
      ruleFiles: rules.map((name) => ({ name, exists: fs.existsSync(name) })),
      pins: pinned(session),
      local: Boolean(local),
      workspacePath: process.cwd(),
    },
    choices: db.choices || {},
    efforts: db.efforts || {},
    recent: db.recent || {},
    conditions,
    reserved: [...new Set(reservedWords)],
  };
}

function cleanStep(raw, loadedSkills, allowFollowCurrent = false) {
  if (!raw || typeof raw !== "object") throw Error("Invalid step.");
  const skill = typeof raw.skill === "string" ? raw.skill.trim() : "";
  if (skill && !loadedSkills.has(skill))
    throw Error("Unknown skill: /" + skill);
  const instruction =
    typeof raw.instruction === "string" && raw.instruction.trim()
      ? raw.instruction.trim()
      : skill
        ? "Apply the selected skill to the requested task."
        : "";
  if (!instruction) throw Error("Add step instructions or attach a skill.");
  const a = typeof raw.a === "string" ? raw.a.trim() : "";
  if (a) {
    if (!agents.includes(a)) throw Error("Unknown CLI: " + a);
  } else if (!allowFollowCurrent) {
    throw Error("Choose a CLI for every workflow step.");
  }
  const model = a && typeof raw.model === "string" ? raw.model.trim() : "";
  const effort = a && typeof raw.effort === "string" ? raw.effort.trim() : "";
  return {
    ...(a ? { a, model, ...(effort ? { effort } : {}) } : {}),
    ...(skill ? { skill } : {}),
    instruction,
    write: Boolean(raw.write),
    ...conditionFields({ after: raw.after, retries: Number(raw.retries) }),
  };
}

function cleanModel(value) {
  const model = value === "default" ? "" : String(value ?? "").trim();
  if (model && (model.startsWith("-") || /[\x00-\x1f\x7f]/.test(model)))
    throw Error("Invalid model ID.");
  return model;
}
function cleanEffort(value) {
  const effort = String(value ?? "").trim();
  if (effort && !/^[a-z]+$/.test(effort))
    throw Error("Invalid effort level.");
  return effort;
}
let rtkInstallAbort = null;
const cleanName = (value) =>
  String(value || "")
    .trim()
    .replace(/^\//, "")
    .toLowerCase();

export async function handleStudioAction(msg, ctx) {
  const {
    db,
    library,
    agent,
    loadedSkills,
    installed,
    session,
    safeSave,
    rememberChoice,
    changeMode,
    switchTo,
    setAuto,
    redraw,
    emitResult,
    emitStudio,
  } = ctx;
  const reply = (ok, payload) =>
    emitResult(
      ok
        ? { id: msg.id, ok: true, data: payload }
        : { id: msg.id, ok: false, error: payload },
    );
  const sync = () => {
    redraw((n) => n + 1);
    emitStudio();
  };
  try {
    const action = msg.action;
    if (action === "api.configure" || action === "api.disconnect") {
      if(ctx.busy) throw Error("Finish the current task first.");
      if(action==="api.disconnect") disconnectApi();
      else configureApi({base:msg.base,model:msg.model,key:msg.secret});
      modelLists.delete("api");
      refreshProviders();
      if (apiInfo()) {
        db.choices.api=apiInfo().model;
        switchTo("api");
      } else if(agent==="api" && installed.some(a=>a!=="free")) switchTo(installed.find(a=>a!=="free"));
      sync();
      return reply(true,null);
    }
    if (action === "auth.open") {
      const id = msg.provider;
      if (ctx.busy || !Object.hasOwn(providers, id))
        throw Error("Provider is busy or missing.");
      const state = await authState(id);
      if (state.status === "missing") {
        if (!providers[id].pkg || !msg.confirm)
          throw Error("Confirm provider installation first.");
        await openTerminal({ install: id });
      } else if (
        state.status === "out" ||
        (state.status === "unknown" && msg.confirm)
      ) {
        await openTerminal(id);
      } else throw Error("Account status changed. Refresh to check.");
      return reply(true, null);
    }
    if (action === "fonts.install") {
      if (!msg.confirm) throw Error("Confirm font setup first.");
      const { installFonts } = await import("../../src/fonts/install.mjs");
      return reply(true, installFonts());
    }
    if (action === "auth.status") {
      refreshProviders();
      sync();
      const pairs = await Promise.all(
        Object.keys(providers).map(async (id) => [
          id,
          await authState(id).catch(() => ({
            status: "unknown",
            label: "Status unverified",
            canLogout: false,
          })),
        ]),
      );
      return reply(true, Object.fromEntries(pairs));
    }
    if (action === "auth.logout") {
      if (ctx.busy || msg.confirm !== true)
        throw Error("Finish the current task and confirm logout.");
      return reply(true, await logoutProvider(msg.provider));
    }
    if (action === "refresh") {
      library.refresh();
      sync();
      return reply(true, null);
    }
    if (action === "models") {
      const a = String(msg.agent || agent);
      if (!installed.includes(a)) throw Error("CLI not installed: " + a);
      const ids = await desktopModels(a);
      return reply(true, { ids });
    }
    if (action === "efforts") {
      const a = String(msg.agent || agent);
      if (!installed.includes(a)) return reply(true, { levels: [] });
      const list = await levels(a, String(msg.model || ""));
      return reply(true, { levels: list });
    }
    if (action === "workflow.save") {
      ctx.refreshFlows();
      library.refresh();
      const name = cleanName(msg.name);
      const original = msg.original ? cleanName(msg.original) : "";
      if (!validName(name, loadedSkills))
        throw Error(
          "Choose a lowercase slash name (letters, numbers, hyphens) not reserved by Tria or a skill.",
        );
      if (Object.hasOwn(library.flows, name))
        throw Error("/" + name + " is already used by a specialist.");
      if (name !== original && Object.hasOwn(db.flows, name))
        throw Error("/" + name + " already exists.");
      if (!Array.isArray(msg.steps) || !msg.steps.length)
        throw Error("Add at least one step.");
      const steps = msg.steps.map((s) => cleanStep(s, loadedSkills, false));
      if (steps[0]?.after === "retry")
        throw Error(
          "Step 1 cannot retry a previous step. Move it later or change its condition.",
        );
      if (original && original !== name) delete db.flows[original];
      db.flows[name] = steps;
      safeSave();
      sync();
      return reply(true, { name });
    }
    if (action === "workflow.delete") {
      ctx.refreshFlows();
      const name = cleanName(msg.name);
      if (!Object.hasOwn(db.flows, name))
        throw Error("Unknown workflow: /" + name);
      delete db.flows[name];
      safeSave();
      sync();
      return reply(true, { name });
    }
    if (action === "workflow.export") {
      ctx.refreshFlows();
      return reply(true, {
        json: exportWorkflow(db.flows, cleanName(msg.name)),
      });
    }
    if (action === "workflow.import") {
      ctx.refreshFlows();
      library.refresh();
      const parsed = parseWorkflowImport(String(msg.raw || ""), agents);
      if (!validName(parsed.name, loadedSkills))
        throw Error("Name conflicts with a command or skill: /" + parsed.name);
      if (Object.hasOwn(library.flows, parsed.name))
        throw Error("Name conflicts with a specialist: /" + parsed.name);
      if (parsed.steps[0]?.after === "retry")
        throw Error("Step 1 cannot retry a previous step.");
      if (msg.commit) {
        if (Object.hasOwn(db.flows, parsed.name) && !msg.overwrite)
          throw Error("Workflow already exists: /" + parsed.name);
        db.flows[parsed.name] = parsed.steps;
        safeSave();
        sync();
      }
      return reply(true, parsed);
    }
    if (action === "specialist.save") {
      ctx.refreshFlows();
      library.refresh();
      const name = cleanName(msg.name);
      const original = msg.original ? cleanName(msg.original) : "";
      if (!validName(name, loadedSkills))
        throw Error(
          "Choose a lowercase slash name not reserved by Tria or a skill.",
        );
      if (Object.hasOwn(db.flows, name))
        throw Error("/" + name + " is already used by a workflow.");
      if (name !== original && Object.hasOwn(library.flows, name))
        throw Error("/" + name + " already exists.");
      const step = cleanStep(msg.step, loadedSkills, true);
      if (original && original !== name) {
        delete library.flows[original];
        if (db.agentNotes?.[original] !== undefined) {
          db.agentNotes ??= {};
          db.agentNotes[name] = db.agentNotes[original];
          delete db.agentNotes[original];
        }
      }
      library.flows[name] = [step];
      library.save();
      if (msg.note !== undefined) {
        db.agentNotes ??= {};
        const trimmed = String(msg.note).trim();
        if (trimmed) db.agentNotes[name] = trimmed;
        else delete db.agentNotes[name];
        safeSave();
      } else if (original && original !== name) {
        safeSave();
      }
      sync();
      return reply(true, { name });
    }
    if (action === "specialist.delete") {
      library.refresh();
      const name = cleanName(msg.name);
      if (!Object.hasOwn(library.flows, name))
        throw Error("Unknown specialist: /" + name);
      delete library.flows[name];
      library.save();
      if (db.agentNotes?.[name] !== undefined) {
        delete db.agentNotes[name];
        safeSave();
      }
      sync();
      return reply(true, { name });
    }
    if (action === "specialist.export") {
      library.refresh();
      const name = cleanName(msg.name);
      const step = library.flows[name]?.[0];
      if (!step) throw Error("Unknown specialist: /" + name);
      const resolved = {
        ...step,
        a: step.a || agent,
        model: step.a ? step.model || "" : db.choices[agent] || "",
        effort: step.a
          ? step.effort || ""
          : savedEffort(db, agent, db.choices[agent] || ""),
      };
      return reply(true, {
        json: exportWorkflow({ [name]: [resolved] }, name),
      });
    }
    if (action === "specialist.import") {
      ctx.refreshFlows();
      library.refresh();
      const parsed = parseWorkflowImport(String(msg.raw || ""), agents);
      if (parsed.steps.length !== 1)
        throw Error("Expected one specialist definition in JSON.");
      if (
        !validName(parsed.name, loadedSkills) ||
        Object.hasOwn(db.flows, parsed.name)
      )
        throw Error(
          "Name conflicts with a command, workflow or skill: /" + parsed.name,
        );
      if (msg.commit) {
        library.flows[parsed.name] = parsed.steps;
        library.save();
        sync();
      }
      return reply(true, { name: parsed.name, step: parsed.steps[0] });
    }
    if (action === "settings.update") {
      const p = msg.patch || {};
      if (p.agent !== undefined) {
        const a = String(p.agent);
        if (!installed.includes(a)) throw Error("CLI not installed: " + a);
        if (a === "free" && !gatewayConfigured())
          throw Error("No Custom Gateway detected. Use Claude Code instead.");
        switchTo(a);
      }
      if (p.model !== undefined) {
        const a = String(p.modelAgent || p.agent || agent);
        if (!installed.includes(a)) throw Error("CLI not installed: " + a);
        const model = cleanModel(p.model);
        db.choices[a] = model;
        if (model)
          db.recent[a] = [...new Set([model, ...(db.recent[a] || [])])].slice(
            0,
            10,
          );
        if (p.effort !== undefined) {
          db.efforts ??= {};
          db.efforts[effortKey(a, model)] = cleanEffort(p.effort);
        }
        rememberChoice(a, { model });
        safeSave();
      } else if (p.effort !== undefined) {
        const a = String(p.effortAgent || agent);
        const model = db.choices[a] || "";
        const effort = cleanEffort(p.effort);
        db.efforts ??= {};
        db.efforts[effortKey(a, model)] = effort;
        rememberChoice(a, { model });
        safeSave();
      }
      if (p.mode !== undefined) {
        const m = String(p.mode);
        const target = String(p.agent || agent);
        if (!supported(target).includes(m))
          throw Error(target + " does not support " + m + " mode.");
        if (m === "full" && !msg.confirmFull)
          throw Error("Confirm Full access before enabling.");
        changeMode(m);
      }
      if (p.role !== undefined) {
        const { role, a, model, effort } = p.role || {};
        if (!roles.includes(role)) throw Error("Unknown role.");
        if (!installed.includes(a)) throw Error("CLI not installed: " + a);
        if (a === "free" && !gatewayConfigured())
          throw Error("No Custom Gateway detected.");
        db.roles ??= {};
        db.roles[role] = {
          a,
          model: cleanModel(model),
          effort: cleanEffort(effort),
        };
        safeSave();
      }
      if (p.clearRole !== undefined) {
        if (!roles.includes(p.clearRole)) throw Error("Unknown role.");
        if (db.roles) delete db.roles[p.clearRole];
        safeSave();
      }
      if (p.improve !== undefined) {
        if (!["off", "preview", "always"].includes(p.improve))
          throw Error("Choose off, preview or always.");
        db.improve = p.improve;
        safeSave();
      }
      if (p.pipelineSuggestions !== undefined) {
        db.pipelineSuggestions = Boolean(p.pipelineSuggestions);
        safeSave();
      }
      if (p.economyMode !== undefined) {
        db.economyMode = Boolean(p.economyMode);
        safeSave();
      }
      if (p.autoModel !== undefined) {
        db.autoModel = Boolean(p.autoModel);
        safeSave();
      }
      if (p.tokenBudget !== undefined) {
        const n = Number(p.tokenBudget);
        if (!Number.isSafeInteger(n) || n < 0)
          throw Error("Budget must be 0 (off) or a positive whole number.");
        db.tokenBudget = n;
        safeSave();
      }
      if (p.voice !== undefined) {
        const choice = voiceOptions(db).choices.find(
          (c) => c.id === p.voice && c.available,
        );
        if (!choice)
          throw Error(
            "Install the selected speech engine and language model first.",
          );
        db.voiceEngine = choice.engine;
        db.voiceLanguage = choice.engine === "apple" ? undefined : choice.id;
        safeSave();
      }
      if (p.leanAgy !== undefined) {
        setAgyContext(db, session, Boolean(p.leanAgy));
        safeSave();
      }
      if (p.audioRouting !== undefined) {
        db.audioRouting = Boolean(p.audioRouting);
        setAuto(db.audioRouting);
        rememberChoice(agent, { routing: true });
        safeSave();
      }
      if (p.editor !== undefined) {
        const ed = String(p.editor).trim();
        if (!detectEditors().includes(ed))
          throw Error("This editor is no longer installed.");
        if (ed === "auto") {
          delete db.editor;
          delete process.env.TRIA_IDE;
        } else {
          process.env.TRIA_IDE = db.editor = ed;
        }
        safeSave();
      }
      sync();
      return reply(true, null);
    }
    if (action === "pins.add" || action === "pins.remove") {
      const pins = [...pinned(session)];
      if (action === "pins.add") {
        const note = String(msg.note || "").trim();
        if (!note || note.length > 500 || pins.length >= 5)
          throw Error("Use up to five notes of 500 characters each.");
        pins.push(note);
      } else {
        if (
          !Number.isInteger(msg.index) ||
          pins[msg.index] !== msg.note ||
          !msg.note
        )
          throw Error("Note changed. Reopen settings.");
        pins.splice(msg.index, 1);
      }
      const previous = {pins:session.pins,notes:session.notes};
      session.pins = pins;
      session.notes = pins.join("\n\n");
      try {ctx.save()} catch(error) {Object.assign(session,previous);throw error}
      sync();
      return reply(true, null);
    }
    if (action === "approvals.add") {
      const cmd = String(msg.command || "").trim();
      if (
        ctx.busy ||
        !cmd ||
        cmd.length > 500 ||
        /[\x00-\x1f\x7f]/.test(cmd) ||
        !["session", "always"].includes(msg.scope)
      )
        throw Error("Finish the current task and enter one exact command.");
      const key = "cmd:" + cmd;
      ctx.permissionGuard.grant(key, msg.scope);
      if (!ctx.permissionGuard.list()[msg.scope].includes(key))
        throw Error("Could not save approval.");
      sync();
      return reply(true, null);
    }
    if (action === "approvals.revoke") {
      if (ctx.busy)
        throw Error("Finish the current task before revoking approvals.");
      const key = String(msg.key || "");
      ctx.permissionGuard.revoke(
        msg.scope === "session" ? "session" : "always",
        key,
      );
      sync();
      return reply(true, null);
    }
    if (action === "approvals.clear") {
      if (ctx.busy)
        throw Error("Finish the current task before revoking approvals.");
      ctx.permissionGuard.clearAll();
      sync();
      return reply(true, null);
    }
    if (action === "rule.read") {
      const name = String(msg.name || "");
      if (!rules.includes(name)) throw Error("Unknown rule file.");
      if (policy().blocked(name)) throw Error("Excluded by .triaignore.");
      const exists = fs.existsSync(name);
      return reply(true, {
        name,
        exists,
        content: exists ? readDoc(name) : "# Project instructions\n",
      });
    }
    if (action === "rule.write") {
      if (ctx.access === "plan" || ctx.busy)
        throw Error("Finish the task and leave Plan mode before editing rule files.");
      const name = String(msg.name || "");
      if (!rules.includes(name)) throw Error("Unknown rule file.");
      if (policy().blocked(name)) throw Error("Excluded by .triaignore.");
      const stat = fs.lstatSync(name, { throwIfNoEntry: false });
      if (stat && !stat.isFile()) throw Error("Choose a regular rule file.");
      const content = String(msg.content ?? "");
      if (Buffer.byteLength(content) > 48000)
        throw Error("Rule files must fit within 48,000 bytes.");
      if ((stat ? readDoc(name) : null) !== msg.original)
        throw Error("This rule changed on disk. Reopen it before saving.");
      writeAtomic(name, content, stat ? stat.mode & 0o777 : 0o600);
      sync();
      return reply(true, { name });
    }
    if (action === "file.preview") {
      const raw = String(msg.path || "").trim();
      if (!raw) throw Error("File path required.");
      const root = fs.realpathSync(path.resolve(process.cwd()));
      const tmpRoot = fs.realpathSync(os.tmpdir());
      const candidate = path.resolve(root, raw);
      const stat = fs.lstatSync(candidate, { throwIfNoEntry: false });
      if (!stat || !stat.isFile()) throw Error("Not a regular file.");
      const real = fs.realpathSync(candidate);
      const inProject = real === root || real.startsWith(root + path.sep);
      const isE2eArtifact =
        real.startsWith(tmpRoot + path.sep) &&
        /^tria-e2e-[a-zA-Z0-9_-]+$/.test(path.basename(path.dirname(real)));
      if (!inProject && !isE2eArtifact)
        throw Error("Can only preview files inside the current project.");
      const rel = inProject ? path.relative(root, real) : real;
      if (inProject && policy().blocked(rel)) throw Error("Excluded by .triaignore.");
      const ext = path.extname(real).toLowerCase();
      const imageMimes = {
        ".png": "image/png",
        ".jpg": "image/jpeg",
        ".jpeg": "image/jpeg",
        ".webp": "image/webp",
        ".gif": "image/gif",
        ".bmp": "image/bmp",
        ".ico": "image/x-icon",
      };
      const videoMimes = {
        ".mp4": "video/mp4",
        ".webm": "video/webm",
        ".mov": "video/quicktime",
        ".m4v": "video/mp4",
      };
      if (Object.hasOwn(imageMimes, ext)) {
        if (stat.size > 10 * 1024 * 1024)
          throw Error("Image is too large to preview (>10 MB).");
        const mediaUrl =
          "data:" +
          imageMimes[ext] +
          ";base64," +
          fs.readFileSync(real).toString("base64");
        return reply(true, { path: rel, content: "", mediaUrl, mediaKind: "image" });
      }
      if (Object.hasOwn(videoMimes, ext)) {
        if (stat.size > 25 * 1024 * 1024)
          throw Error("Video is too large to preview (>25 MB).");
        const mediaUrl =
          "data:" +
          videoMimes[ext] +
          ";base64," +
          fs.readFileSync(real).toString("base64");
        return reply(true, { path: rel, content: "", mediaUrl, mediaKind: "video" });
      }
      if (stat.size > 128000) throw Error("File is too large to preview (>128 KB).");
      const content = readDoc(real, 128000);
      if (content.includes("\0")) throw Error("Binary files cannot be previewed.");
      return reply(true, { path: rel, content });
    }
    if (action === "ignore.read") return reply(true, exclusionSettings());
    if (action === "ignore.write") {
      if (ctx.access === "plan" || ctx.busy)
        throw Error(
          "Finish the task and leave Plan mode before saving exclusions.",
        );
      const stat = fs.lstatSync(policyFile, { throwIfNoEntry: false });
      if (stat && !stat.isFile())
        throw Error("Expected a regular .triaignore file.");
      if (exclusionSettings().original !== msg.original)
        throw Error("Exclusions changed on disk. Reopen the editor.");
      const content = ignoreHeader + "\n" + String(msg.content ?? "");
      if (Buffer.byteLength(content) > 256000 || content.includes("\0"))
        throw Error("Invalid or oversized exclusion list.");
      writeAtomic(policyFile, content, stat ? stat.mode & 0o777 : 0o600);
      sync();
      return reply(true, exclusionSettings());
    }
    if (action === "privacy.localOnly") {
      const next = Boolean(msg.enabled);
      if (Boolean(db.localOnly) !== next) {
        db.localOnly = next;
        save();
      }
      return reply(true, { localOnly: next });
    }
    if (action === "profiles.list") {
      return reply(true, {
        templates: PROVIDER_TEMPLATES.filter((t) => t.adapter !== "cli").map(
          ({ id, label, baseUrl, auth, keyEnv }) => ({
            id,
            label,
            baseUrl,
            auth,
            keyEnv: keyEnv || "",
          }),
        ),
        profiles: listProfiles(),
      });
    }
    if (action === "profiles.save") {
      validateBaseUrl(msg.baseUrl, {
        requireAuth: msg.auth !== "none",
        localOnly: Boolean(db.localOnly || msg.localOnly),
      });
      const saved = saveProfile({
        name: msg.name,
        template: msg.template,
        baseUrl: msg.baseUrl,
        model: msg.model,
        auth: msg.auth,
        keyEnv: msg.keyEnv,
      });
      if (msg.apiKey && saved.auth !== "none") {
        setProfileSecret(saved.name, String(msg.apiKey));
      }
      return reply(true, saved);
    }
    if (action === "profiles.remove") {
      return reply(true, deleteProfile(String(msg.name || "")));
    }
    if (action === "profiles.test") {
      const profile = listProfiles().find((p) => p.name === msg.name);
      if (!profile) throw Error("Profile not found.");
      validateBaseUrl(profile.baseUrl, {
        requireAuth: profile.auth !== "none",
        localOnly: Boolean(db.localOnly || msg.localOnly),
      });
      let apiKey = msg.apiKey || (profile.keyEnv ? process.env[profile.keyEnv] : "") || "";
      if (!apiKey && profile.auth !== "none") {
        try {
          apiKey = getProfileSecret(profile.name);
        } catch {}
      }
      return reply(
        true,
        await probeEndpoint({
          baseUrl: profile.baseUrl,
          apiKey,
          model: profile.model,
        }),
      );
    }
    if (action === "profiles.usage") {
      if (db.localOnly || msg.localOnly)
        throw Error("Local-only privacy mode blocks remote OpenRouter usage requests.");
      const profile = listProfiles().find((p) => p.name === msg.name);
      if (!profile || profile.template !== "openrouter")
        throw Error("Usage lookup is supported for OpenRouter profiles.");
      let apiKey = (profile.keyEnv ? process.env[profile.keyEnv] : "") || "";
      if (!apiKey) apiKey = getProfileSecret(profile.name);
      return reply(true, await fetchOpenRouterUsage({ apiKey }));
    }
    if (action === "usage.limits") {
      const id = msg.provider;
      if (!["agy", "codex"].includes(id) || !installed.includes(id))
        throw Error("No supported CLI detected.");
      try {
        return reply(true, quotaGroups(id, await quotaData(id)));
      } catch {
        throw Error(
          "Could not read account limits. Check sign-in and try again.",
        );
      }
    }
    const mcpAgent = msg.provider || agent;
    if (
      ["mcp.list", "mcp.add", "mcp.remove"].includes(action) &&
      !installed.includes(mcpAgent)
    )
      throw Error("Select an installed CLI.");
    if (action === "mcp.list") {
      const out = await mcp(mcpAgent, mcpArgs(mcpAgent, "list"));
      return reply(true, { output: out });
    }
    if (action === "mcp.add") {
      if (ctx.busy || ctx.access === "plan")
        throw Error("Finish the task and leave Plan mode before adding MCP servers.");
      const out = await mcp(
        mcpAgent,
        mcpArgs(
          mcpAgent,
          "add",
          String(msg.name || "").trim(),
          String(msg.url || "").trim(),
        ),
      );
      return reply(true, { output: out });
    }
    if (action === "mcp.remove") {
      if (ctx.busy || ctx.access === "plan")
        throw Error("Finish the task and leave Plan mode before removing MCP servers.");
      const out = await mcp(
        mcpAgent,
        mcpArgs(mcpAgent, "remove", String(msg.name || "").trim()),
      );
      return reply(true, { output: out });
    }
    if (action === "mcp.test") {
      const out = await testMcp(String(msg.url || "").trim());
      return reply(true, { output: out });
    }
    if (action === "doctor.run") {
      return reply(true, { output: await doctor() });
    }
    if (action === "rtk.gain") {
      if (!resolveTool("rtk"))
        return reply(true, {
          installed: false,
          canInstall: process.platform === "darwin" && !!resolveTool("brew"),
        });
      let summary;
      try {({summary}=JSON.parse(await exec("rtk",["gain","--format","json"])));}
      catch { /* Configuration remains available without a tracking database. */ }
      return reply(true,{installed:true,summary,connected:rtkConnections()});
    }
    if (action === "rtk.cancel") {
      rtkInstallAbort?.abort();
      rtkInstallAbort = null;
      return reply(true, { cancelled: true });
    }
    if (action === "rtk.configure") {
      const flags = {
        codex: ["--codex"],
        claude: ["--agent", "claude","--auto-patch"],
        gemini: ["--gemini","--auto-patch"],
        agy: ["--agent", "antigravity"],
      };
      if (
        ctx.busy ||
        ctx.access === "plan" ||
        msg.confirm !== true ||
        !Object.hasOwn(flags, msg.provider) ||
        !installed.includes(msg.provider)
      )
        throw Error(
          "Choose an installed CLI and confirm setup outside Plan mode.",
        );
      if (!resolveTool("rtk")) {
        if (
          msg.install !== true ||
          process.platform !== "darwin" ||
          !resolveTool("brew")
        )
          throw Error("Install RTK first.");
        rtkInstallAbort?.abort();
        const abort = new AbortController();
        rtkInstallAbort = abort;
        try {
          await execTool("brew", ["install", "rtk-ai/tap/rtk-oss"], {
            cwd: os.homedir(),
            timeout: 180000,
            signal: abort.signal,
          });
        } finally {
          if (rtkInstallAbort === abort) rtkInstallAbort = null;
        }
      }
      if(rtkConnections().includes(msg.provider))return reply(true,{configured:true});
      await execTool("rtk", ["init", "-g", ...flags[msg.provider]], {
        cwd: os.homedir(),
        timeout: 30000,
      });
      return reply(true,{configured:rtkConnections().includes(msg.provider)});
    }
    if (action === "git.overview") {
      const [info, branches, ci, readiness, prePr] = await Promise.all([
        gitStatusTree(process.cwd()),
        gitBranches(process.cwd()).catch(() => []),
        ciStatus(process.cwd(), { localOnly: Boolean(db.localOnly) }),
        gitPrReadiness(process.cwd()),
        gitPrePrFiles(process.cwd()).catch(() => ({ base: "HEAD", files: [] })),
      ]);
      return reply(true, {
        ...info,
        branches,
        ci,
        readiness,
        prePr,
        deployPresets: detectDeployTargets(process.cwd()),
      });
    }
    if (action === "git.deployGenerate") {
      if (ctx.access === "plan" || ctx.busy)
        throw Error("Leave Plan mode before generating CI/CD workflows.");
      const res = writeDeployWorkflow(process.cwd(), String(msg.target || "ci"), {
        overwrite: Boolean(msg.overwrite),
        access: ctx.access,
      });
      return reply(true, res);
    }
    if (action === "git.push") {
      if (db.localOnly)
        throw Error("Local-only privacy mode blocks pushing to remote.");
      if (ctx.access === "plan" || ctx.busy || msg.confirm !== true)
        throw Error("Confirm push outside Plan mode.");
      return reply(true, await gitPush(process.cwd(), { access: ctx.access }));
    }
    if (action === "deploy.accounts") {
      return reply(true, await connectedDeployAccounts(process.cwd()));
    }
    if (action === "deploy.connect") {
      if (ctx.busy) throw Error("Finish the current task first.");
      const id = String(msg.service || "");
      const svc = DEPLOY_SERVICES.find((s) => s.id === id);
      if (!svc) throw Error("Unknown service.");
      const mode = msg.mode === "install" ? "install" : "login";
      if (mode === "install" && msg.confirm !== true)
        throw Error("Confirm installation first.");
      await openTerminal({ deployService: id, mode });
      return reply(true, null);
    }
    if (action === "deploy.recent") {
      if (db.localOnly) return reply(true, []);
      return reply(true, await recentDeployments(process.cwd()));
    }
    if (action === "deploy.run") {
      if (db.localOnly)
        throw Error("Local-only privacy mode blocks remote deployments.");
      if (ctx.access === "plan" || ctx.busy || msg.confirm !== true)
        throw Error("Confirm deployment outside Plan mode.");
      return reply(
        true,
        await runDeploy(process.cwd(), String(msg.target || ""), {
          env: msg.env === "production" ? "production" : "preview",
          access: ctx.access,
        }),
      );
    }
    if (action === "git.prune") {
      if (ctx.access === "plan" || ctx.busy)
        throw Error("Leave Plan mode and finish the current task first.");
      return reply(true, await gitPruneWorktrees(process.cwd()));
    }
    if (action === "git.sync") {
      if (ctx.access === "plan" || ctx.busy)
        throw Error("Leave Plan mode and finish the current task first.");
      const res = await gitSyncMain(process.cwd(), msg.base || "");
      sync();
      return reply(true, res);
    }
    if (action === "git.switch") {
      if (ctx.access === "plan" || ctx.busy)
        throw Error("Leave Plan mode and finish the current task before switching branches.");
      const branch = await gitSwitchBranch(
        process.cwd(),
        msg.branch,
        Boolean(msg.create),
      );
      return reply(true, { branch });
    }
    if (action === "git.worktreeAdd") {
      if (ctx.access === "plan" || ctx.busy)
        throw Error("Leave Plan mode and finish the current task first.");
      return reply(
        true,
        await gitWorktreeAdd(process.cwd(), msg.branch, {
          includeEnv: Boolean(msg.includeEnv),
        }),
      );
    }
    if (action === "git.worktreeRemove") {
      if (ctx.access === "plan" || ctx.busy)
        throw Error("Leave Plan mode and finish the current task first.");
      return reply(true, {
        removed: await gitWorktreeRemove(process.cwd(), msg.path),
      });
    }
    if (action === "git.commit") {
      if (ctx.access === "plan" || ctx.busy)
        throw Error("Leave Plan mode and finish the current task first.");
      const commit = await gitSafeCommit(process.cwd(), msg.message, {
        stageAll: msg.stageAll !== false,
        access: ctx.access,
      });
      sync();
      return reply(true, { commit });
    }
    if (action === "git.merge") {
      if (ctx.access === "plan" || ctx.busy)
        throw Error("Leave Plan mode and finish the current task first.");
      const res = await gitMergeBranch(process.cwd(), msg.branch, {
        target: msg.target,
        squash: Boolean(msg.squash),
        access: ctx.access,
      });
      sync();
      return reply(true, res);
    }
    if (action === "git.createPr") {
      if (db.localOnly)
        throw Error("Local-only privacy mode blocks remote PR creation.");
      if (ctx.access === "plan" || ctx.busy || msg.confirm !== true)
        throw Error("Confirm PR creation outside Plan mode.");
      const res = await gitCreatePr(process.cwd(), {
        title: msg.title,
        body: msg.body,
        base: msg.base,
        push: Boolean(msg.push),
        access: ctx.access,
      });
      return reply(true, res);
    }
    if (action === "git.ciGenerate") {
      if (ctx.access === "plan" || ctx.busy)
        throw Error("Leave Plan mode before generating ci.yml.");
      const res = writeCiWorkflow(process.cwd(), {
        overwrite: Boolean(msg.overwrite),
      });
      return reply(true, res);
    }
    if (action === "db.overview") {
      return reply(true, detectDatabases(process.cwd()));
    }
    if (action === "db.schema") {
      return reply(true, await inspectDbSchema(process.cwd(), String(msg.target || "")));
    }
    if (action === "db.query") {
      return reply(
        true,
        await runDbQuery(process.cwd(), String(msg.target || ""), String(msg.sql || ""), {
          access: ctx.access,
        }),
      );
    }
    if (action === "db.httpTest") {
      return reply(
        true,
        await testLocalEndpoint(String(msg.url || ""), {
          method: msg.method,
          body: msg.body,
        }),
      );
    }
    if (action === "usage.report") {
      return reply(true, {
        output: usageReport(
          session,
          db.sessions || [],
          db.tokenBudget,
          db.leanAgy,
          72,
        ),
      });
    }
    if (action === "usage.data") {
      const turns = session?.turns || [];
      return reply(true, {
        claudeWindow: (db.sessions || [])
          .flatMap((s) => s.turns)
          .filter(
            (t) =>
              t.a === "claude" &&
              t.usage?.claudeWindow?.resetsAt > Date.now() / 1000,
          )
          .sort((a, b) => b.at - a.at)[0]?.usage.claudeWindow,
        savings: promptSavings(turns),
        summary: usageSummary(db.sessions || []),
        providers: providerUsage(
          db.sessions || [],
          installed.filter((a) => a !== "free" || gatewayConfigured()),
        ),
        session: {
          ...totals(turns),
          spent: spent(turns),
          turnsCount: turns.length,
        },
        budget: db.tokenBudget || 0,
        turns: turns
          .slice(-10)
          .reverse()
          .map((t) => ({
            a: t.a,
            model: t.model || "",
            role: t.workflowStep || t.role || "chat",
            at: t.at || 0,
            tokens: tokens(t.usage),
          })),
      });
    }
    throw Error("Unknown studio action: " + action);
  } catch (e) {
    return reply(false, e?.message || String(e));
  }
}
