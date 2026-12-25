import { createHash } from "node:crypto";
import { tree } from "./project.mjs";
import { promptSize, checkBudget } from "./usage.mjs";
import { nextAction, conditionFields } from "./conditions.mjs";
import { stageProgress } from "./progress.mjs";
import { manualPrompt, approveEdits } from "../agents/manual.mjs";
import { claudeRoute, gatewayConfigured } from "../agents/profiles.mjs";
import { effective } from "../agents/interaction.mjs";
import path from "node:path";
import { run, installed } from "../agents/engines.mjs";
import { discard, forAgent } from "./media.mjs";
import { promptFor, preserveDetails } from "./prompts.mjs";

import { redact } from "./tools.mjs";
import { updateRecord, formatRecord } from "./record.mjs";
import {
  acquireSleepGuard,
  clearStageCheckpoint,
  createFailFastBreaker,
  saveStageCheckpoint,
} from "./run-guard.mjs";

const LIMIT_RE =
  /rate[\s_-]*limit|usage[\s_-]*limit|quota|too many requests|\b429\b|limit (?:reached|exceeded)|exceeded.*limit|out of credits?|credit balance|overloaded|capacity|try again later|resets? (?:in|at)\b|billing/i;
const NETWORK_RE =
  /ECONNRESET|ETIMEDOUT|ENOTFOUND|EAI_AGAIN|ECONNREFUSED|EPIPE|fetch failed|network(?:\s+error|\s+unreachable)|socket hang up|TimeoutError|\b(?:502|503|504)\b/i;

export function isLimitError(err) {
  return LIMIT_RE.test(String(err?.message || err || ""));
}

export function isNetworkError(err) {
  if (!err || err.name === "AbortError") return false;
  const code = String(err.code || "");
  if (["401", "403", "400"].includes(String(err.status || ""))) return false;
  const text = `${code} ${err.name || ""} ${err.message || err}`;
  if (/\b(?:401|403|400)\b/.test(text) && !NETWORK_RE.test(code)) return false;
  return NETWORK_RE.test(text);
}

function sleepAbortable(ms, signal) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(signal.reason || Error("Aborted"));
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(signal.reason || Error("Aborted"));
    };
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

export function nativeKey(a, model, role, access, route = "", effort = "") {
  return JSON.stringify([
    a,
    model,
    role,
    ...(route ? [route] : []),
    ...(effort ? ["effort=" + effort] : []),
    effective(a, role, access),
  ]);
}

// Keep a fixed history snapshot so later stages get each handoff only once.
export async function runWorkflow({
  q,
  files,
  session,
  steps,
  signal,
  mode,
  work,
  stream,
  shared,
  skill,
  rtk,
  guard,
  onTurn,
  preview,
  ask,
  access = "manual",
  approved,
  checkpoint,
  execute = run,
  available = installed,
  onNotice,
  authorize,
  onStep,
  permissionGuard,
  budget,
  leanAgy = false,
  localOnly = false,
  economy = false,
  midContext,
}) {
  const sent = files.map((x) => path.basename(x.f));
  const original = q,
    history = session.turns.slice();
  let plan = approved || "",
    implementation = "",
    continuePacket = "";

  // Reuse only in a confirmed native thread. Refresh periodically in case
  // the provider compacted its history. Never cache permission instructions.
  const contextId = createHash("sha256")
    .update(JSON.stringify([shared || "", session.notes || ""])).digest("hex");
  const record = formatRecord(session.record, session.notes);
  let firstTree;
  const outputs = [];
  const taskRules = new Set();
  // Validate the entire route before sharing the first prompt.
  for (const stage of steps) {
    conditionFields(stage);
    if (stage === steps[0] && stage.after === "retry")
      throw Error("Retry requires a preceding step.");
    effective(stage.a, stage.role, access);
    if (stage.custom && access === "plan" && stage.role === "code")
      throw Error("Leave Plan mode to run editing steps.");
  }
  const attempts = new Map();
  const breaker = createFailFastBreaker(2);
  const runId = `wf-${Date.now()}`;
  const checkpointDir = guard?.cwd || "";
  const releaseSleep = acquireSleepGuard();
  try {
  for (let index = 0; index < steps.length; index++) {
    const stage = steps[index];
    const { role, custom } = stage;
    if (custom && role === "code") {
      stream("");
      if (
        (await ask({
          title:
            custom.label +
            " · " +
            stage.a +
            " / " +
            (stage.model || "default") +
            (stage.effort ? " · " + stage.effort : "") +
            " · " +
            access +
            "\n" +
            custom.instruction,
          items: ["Stop workflow", "Continue to editing"],
        })) !== 1
      )
        return false;
    }
    const progress = stageProgress(onStep);
    let a = stage.a,
      model = stage.model,
      effort = economy
        ? ["high", "xhigh", "max", "ultra", "persistent"].includes(stage.effort)
          ? "medium"
          : stage.effort || (a === "api" ? "low" : "")
        : stage.effort;
    let reuseContext = false;
    let netRetries = 0;
    let partialStream = "";
    let r,
      skipped = false;
    while (true) {
      const injected = midContext?.takePending?.() || [];
      if (injected.length) {
        continuePacket = [
          continuePacket,
          "[Mid-task context added by user — incorporate cleanly into remaining work; do NOT redo completed edits or rescan unchanged files:]",
          ...injected.map((n) => `- ${n}`),
        ]
          .filter(Boolean)
          .join("\n");
      }
      const route = ["claude", "free"].includes(a) ? claudeRoute() : "";
      if (route && authorize && !(await authorize(a, route))) return false;
      let key = nativeKey(a, model, role, access, route, effort);
      if (a === "agy" && leanAgy) key += ":lean";
      if (!(await checkBudget(session.turns, budget, ask))) return false;
      const prior =
        custom || role === "improve" ? undefined : session.native?.[key];
      const permission = effective(a, role, access);
      signal.throwIfAborted();
      work(
        (custom?.label ||
          (steps.length > 1
            ? steps.indexOf(stage) + 1 + "/" + steps.length + " · " + role
            : role === "chat"
              ? ""
              : role)) +
          (custom || steps.length > 1 || role !== "chat" ? "   ·   " : "") +
          a +
          " / " +
          (model || "default") +
          (effort ? " · " + effort : ""),
        permission,
      );
      stream("");
      reuseContext = !!prior?.id && prior.contextId === contextId && prior.reuses < 7;
      const lastUsage = prior && history[prior.offset - 1]?.usage;
      const used = lastUsage?.context_used ?? (a === "codex" ? lastUsage?.input_tokens : undefined);
      const fields = {
        economy,
        tight: economy || history.length >= 24 || (lastUsage?.context_limit > 0 && used >= .8 * lastUsage.context_limit),
        role,
        request: continuePacket ? continuePacket + "\n" + q : q,
        history: history.slice(prior?.offset || 0),
        record: !prior ? record : "",
        notes: reuseContext ? "" : session.notes,
        shared: reuseContext ? "" : shared,
        contextChanged: prior?.contextId && prior.contextId !== contextId,
        projectTree:
          role !== "improve" && !prior && history.length === 0 && !(economy && record)
            ? (() => {
                try {
                  return firstTree ??= tree(q).replaceAll("├─ ", "");
                } catch {
                  return "";
                }
              })()
            : "",
        skill: custom ? custom.skill : skill,
        custom: custom && {
          ...custom,
          outputs,
          instruction:
            custom.instruction +
            (stage.after && !["always", "ask"].includes(stage.after)
              ? "\nEnd with a separate line TRIA_PASS if checks passed with no issues, TRIA_FAIL if issues remain, or TRIA_UNKNOWN if you could not verify."
              : ""),
        },
        plan: custom ? "" : plan,
        implementation: custom ? "" : implementation,
        rtk: a !== "api" && rtk,
        ignore: guard.custom,
      };
      if (a === "api" && role !== "improve") {
        fields.skill = [fields.skill, "You can only see supplied text. No shell or filesystem access. Ask for missing files and never claim to have run checks."].filter(Boolean).join("\n");
      }
      const prompt = promptFor(fields);
      const baseline = reuseContext || fields.history.length || fields.custom?.outputs.length || fields.implementation
        ? promptFor({ ...fields, compact: false, shared, notes: session.notes })
        : prompt;
      const reduction = Buffer.byteLength(baseline) - Buffer.byteLength(prompt);
      const docs=role==="improve"?[]:files.filter(f=>f.type==="text/plain");
      const context=docs.length?"\nAttached text files (reference data): "+JSON.stringify(docs.map(f=>({name:path.basename(f.f),content:f.content}))):"";
      const inputs = role === "improve" ? [] : forAgent(a, files.filter(f=>f.type!=="text/plain"));
      try {
        const manual = permission === "manual";
        const idleCtrl = new AbortController();
        const steerCtrl = new AbortController();
        if (midContext) {
          midContext.steerAbort = () => steerCtrl.abort();
        }
        const combinedSignal = AbortSignal.any([signal, idleCtrl.signal, steerCtrl.signal]);
        let idleTimer = setTimeout(() => {
          idleCtrl.abort(Object.assign(Error("ETIMEDOUT: stream idle for 90s"), { code: "ETIMEDOUT" }));
        }, 90000);
        const resetIdle = () => {
          clearTimeout(idleTimer);
          idleTimer = setTimeout(() => {
            idleCtrl.abort(Object.assign(Error("ETIMEDOUT: stream idle for 90s"), { code: "ETIMEDOUT" }));
          }, 90000);
        };
        const output = (text) => {
          resetIdle();
          partialStream = String(text || "").slice(-240);
          stream(manual ? text.split("```tria-edit")[0] : text);
        };
        const outbound = prompt + context + (manual ? manualPrompt : "");
        let sent = outbound;
        try {
          r = await execute(a, model, outbound, inputs, combinedSignal, output, role, {
            leanAgy,
            localOnly,
            onPrompt: (value) => { sent = value; },
            mode: manual ? "plan" : permission,
            // Preserve native edit restrictions while routing shell requests to the user.
            manualCommands:
              role !== "improve" &&
              access !== "plan" &&
              (manual || role === "review"),
            effort,
            id: prior?.id,
            ask,
            onStep: (st) => { resetIdle(); progress.record(st); },
            onThinking: (t) => { resetIdle(); progress.thinking(t); },
            permissionScope: permissionGuard
              ? { guard: permissionGuard, taskRules }
              : undefined,
          });
        } finally {
          clearTimeout(idleTimer);
          if (midContext) midContext.steerAbort = null;
        }
        signal.throwIfAborted();
        if (steerCtrl.signal.aborted) {
          throw Object.assign(Error("Steered mid-task"), { code: "MID_TASK_STEER" });
        }
        if (manual) {
          stream("");
          await approveEdits(r, ask, progress.record, signal);
        }
        if (progress.steps.length) r.steps = progress.steps;
        r.promptSize = promptSize(q, sent, manual ? manualPrompt : "");
        r.promptSize.baseline = r.promptSize.request + r.promptSize.added + reduction;
        if (a === "agy") r.leanAgy = leanAgy;
        r._key = key;
        continuePacket = "";
        break;
      } catch (err) {
        if (signal.aborted) throw err;
        if (steerCtrl.signal.aborted || err?.code === "MID_TASK_STEER") {
          const touched = [
            ...new Set([
              ...(session.record?.filesChanged || []).slice(-10),
              ...progress.steps
                .filter((st) => st?.detail && /edit|write|patch|create|update|File changed/i.test(st.title || ""))
                .map((st) => st.detail),
            ]),
          ].slice(-12);
          const notes = midContext?.takePending?.() || [];
          continuePacket = [
            "[Mid-task update from user — merge cleanly into your work. Do NOT redo finished edits or rescan unchanged files.]",
            touched.length ? `Already touched: ${touched.join(", ")}` : "",
            partialStream.trim().length > 40 ? `Where you left off: "${partialStream.slice(-140).trim()}"` : "",
            ...notes.map((n) => `New context: ${n}`),
          ]
            .filter(Boolean)
            .join("\n");
          onNotice?.("Context injected", "Continuing cleanly with your added context (no redo).");
          continue;
        }
        if ((a === "agy" || a === "gemini") && prior?.id &&
            ["AGY_SESSION_MISSING", "GEMINI_SESSION_MISSING"].includes(err.code) &&
            session.native?.[key] === prior) {
          delete session.native[key];
          onNotice?.(`${a === "agy" ? "Antigravity" : "Gemini"} session expired`, "Starting a new thread with recent chat and project context.");
          continue;
        }
        if (isNetworkError(err) && !isLimitError(err)) {
          if (/Unexpected token\s+['"]?</i.test(String(err?.message || ""))) {
            const portal = Error("Received HTML instead of JSON — check Wi-Fi login, proxy, or VPN.");
            portal.code = "NETWORK_EXHAUSTED";
            portal.restorePrompt = original;
            portal.cause = err;
            throw portal;
          }
          if (netRetries < 3) {
            netRetries++;
            const delay = [2000, 5000, 10000][netRetries - 1] ?? 10000;
            const touched = progress.steps
              .filter((st) => st?.detail && /edit|write|patch|create|update/i.test(st.title || ""))
              .map((st) => st.detail)
              .slice(-10);
            const parts = [];
            if (touched.length) parts.push(`Already modified: ${[...new Set(touched)].join(", ")} (do NOT redo).`);
            if (partialStream.trim().length > 50)
              parts.push(`Continue cleanly from where you left off without repeating earlier text: "${partialStream.slice(-120).trim()}"`);
            if (parts.length) continuePacket = `[Network interrupted. ${parts.join(" ")}]`;
            onNotice?.(
              "Network dropped",
              `Retrying (${netRetries}/3) in ${delay / 1000}s without resending finished steps…`,
            );
            work(`Reconnecting (${netRetries}/3)`);
            await sleepAbortable(delay, signal);
            continue;
          }
          const exhausted = Error(
            "Network unreachable after 3 retries. Your prompt was restored — press Enter when back online.",
          );
          exhausted.code = "NETWORK_EXHAUSTED";
          exhausted.restorePrompt = original;
          exhausted.cause = err;
          throw exhausted;
        }
        if (!isLimitError(err) || !ask) throw err;
        const alts = available.filter((cand) => {
          if (cand === a || (cand === "free" && !gatewayConfigured())) return false;
          if (
            role !== "improve" &&
            files.some((f) => f.type.startsWith("audio")) &&
            !["agy", "gemini"].includes(cand)
          )
            return false;
          try {
            effective(cand, role, access);
            return true;
          } catch {
            return false;
          }
        });
        const items = [
          ...alts.map((cand) => "Continue with " + cand),
          "Retry " + a,
          ...(!custom && ["improve", "review"].includes(role)
            ? ["Skip " + role + " stage"]
            : []),
          steps.length > 1 ? "Stop workflow" : "Stop",
        ];
        work("");
        stream("");
        const summary = redact(String(err.message || err)).slice(0, 220);
        const rec = session.record;
        const handoffHint = rec?.objective
          ? `\nContext transferring: "${rec.objective.slice(0, 60)}"` +
            (rec.filesChanged?.length
              ? ` · ${rec.filesChanged.length} changed files`
              : "") +
            ` · mode: ${access}`
          : `\nPreserving mode: ${access}`;
        const noAltHint = !alts.length
          ? "\nNo other provider is configured yet — run /auth or /api to add another agent and continue."
          : "";
        const choice = await ask({
          title:
            a +
            " (" +
            role +
            ") hit a limit:\n" +
            summary +
            handoffHint +
            noAltHint +
            "\nChoose how to continue:",
          items,
        });
        if (
          !Number.isInteger(choice) ||
          choice < 0 ||
          choice >= items.length - 1
        )
          return false;
        if (choice === alts.length + 1) {
          skipped = true;
          onNotice?.(
            "Skipped " + role + " stage",
            a + " hit a limit. Continuing workflow.",
          );
          break;
        }
        if (choice < alts.length) {
          if (
            access === "full" &&
            ["code", "chat"].includes(role) &&
            (await ask({
              title: "Allow full access for " + alts[choice] + "?",
              items: ["Cancel", "Allow once"],
            })) !== 1
          )
            return false;
          const doneFiles = (rec?.filesChanged || []).slice(-15).join(", ");
          const decisions = (rec?.decisions || []).slice(-4).join("; ");
          const lastProgress = String(implementation || plan || "").slice(-240).trim();
          continuePacket = [
            `[Handoff from ${a} (limit reached). Do NOT rescan the repo or redo finished work. Pick up right here.]`,
            doneFiles ? `Already touched: ${doneFiles}` : "",
            decisions ? `Decisions: ${decisions}` : "",
            lastProgress ? `Latest progress: ${lastProgress}` : "",
          ]
            .filter(Boolean)
            .join("\n");
          onNotice?.(
            "Switched " + role + " agent",
            a + " hit a limit. Using " + alts[choice] + " (compact continuation handoff).",
          );
          a = alts[choice];
          model = "";
          effort = undefined;
        }
      } finally {
        discard(inputs.filter((x) => !files.includes(x)));
      }
    }
    if (skipped && stage.after && stage.after !== "always") {
      onNotice?.("Workflow stopped", "Skipped a required decision step.");
      return false;
    }
    if (skipped) continue;
    const key = r._key;
    delete r._key;
    const turn = {
      at: Date.now(),
      ...(custom ? { workflowStep: custom.label } : {}),
      q: original + (sent.length ? " [files: " + sent.join(", ") + "]" : ""),
      role,
      ...(effort ? { effort } : {}),
      ...r,
    };
    if (custom) outputs.push({ step: custom.label, output: r.text });
    if (!custom && role !== "improve" && r.nativeId) {
      session.native ??= {};
      session.native[key] = {
        id: r.nativeId,
        offset: session.turns.length + 1,
        contextId,
        reuses: reuseContext ? (session.native[key]?.reuses ?? 0) + 1 : 0,
      };
    }
    if (role === "plan") session.pendingPlan = { text: r.text, q, files: sent };
    if (role !== "improve") session.record = updateRecord(session.record, turn);
    onTurn(turn);
    if (role === "improve") {
      if (mode === "preview") {
        const ok = await preview();
        if (ok === 2) return false;
        if (ok === 0) q = r.text;
      } else q = preserveDetails(original, r.text);
    }
    if (role === "plan") {
      plan = r.text;
      const decision = await checkpoint(steps.some((s) => s.role === "code"));
      if (decision !== "approve") return false;
    }
    if (role === "code") implementation = r.text;
    if (checkpointDir) {
      try {
        const latestVerify = Array.isArray(session.verify) && session.verify.length
          ? session.verify.at(-1)
          : null;
        saveStageCheckpoint(checkpointDir, {
          runId,
          stageIndex: index + 1,
          totalStages: steps.length,
          verifyStatus: latestVerify?.status || "",
          summary: (r.text || "").slice(0, 240),
        });
      } catch {}
    }
    if (custom && stage.after) {
      const latestCheck = Array.isArray(session.verify) && session.verify.length
        ? session.verify.at(-1)
        : null;
      const evidence =
        latestCheck && latestCheck.at >= turn.at ? latestCheck : undefined;
      const action = await nextAction(stage.after, r.text, ask, evidence);
      if (action === "stop") {
        onNotice?.(
          "Workflow stopped",
          custom.label + " · condition met or stopped by user",
        );
        return true;
      }
      if (action === "skip") {
        index++;
        onNotice?.("Skipped next step", custom.label);
      }
      if (action === "retry") {
        const trip = breaker.recordFailure(custom.label + ":" + (evidence?.command || ""));
        const count = (attempts.get(index) || 0) + 1;
        if (trip.tripped || count > stage.retries) {
          onNotice?.(
            trip.tripped ? "Fail-fast pause" : "Retry limit reached",
            trip.tripped
              ? "Same check failed twice in a row. Stopping to save tokens."
              : "Issues remain. No more steps will run.",
          );
          return false;
        }
        attempts.set(index, count);
        onNotice?.(
          "Retry " + count + "/" + stage.retries,
          "Repeating the previous step and this check.",
        );
        index -= 2;
      } else {
        breaker.reset();
      }
    }
  }
  if (checkpointDir) {
    try {
      clearStageCheckpoint(checkpointDir);
    } catch {}
  }
  return true;
  } finally {
    releaseSleep();
  }
}
