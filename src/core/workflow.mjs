import { tree } from "./project.mjs";
import { promptSize, checkBudget } from "./usage.mjs";
import { nextAction, conditionFields } from "./conditions.mjs";
import { stageProgress } from "./progress.mjs";
import { manualPrompt, approveEdits } from "../agents/manual.mjs";
import { claudeRoute } from "../agents/profiles.mjs";
import { effective } from "../agents/interaction.mjs";
import path from "node:path";
import { run, installed } from "../agents/engines.mjs";
import { discard, forAgent } from "./media.mjs";
import { promptFor, preserveDetails } from "./prompts.mjs";

import { redact } from "./tools.mjs";
import { updateRecord, formatRecord } from "./record.mjs";

const LIMIT_RE =
  /rate[\s_-]*limit|usage[\s_-]*limit|quota|too many requests|\b429\b|limit (?:reached|exceeded)|exceeded.*limit|out of credits?|credit balance|overloaded|capacity|try again later|resets? (?:in|at)\b|billing/i;

export function isLimitError(err) {
  return LIMIT_RE.test(String(err?.message || err || ""));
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
}) {
  const sent = files.map((x) => path.basename(x.f));
  const original = q,
    history = session.turns.slice();
  let plan = approved || "",
    implementation = "";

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
      effort = stage.effort;
    let r,
      skipped = false;
    while (true) {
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
      const prompt = promptFor({
        role,
        request: q,
        history: history.slice(prior?.offset || 0),
        record:
          role !== "improve" && !prior
            ? formatRecord(session.record, session.notes)
            : "",
        notes: session.notes,
        shared,
        projectTree:
          role !== "improve" && !prior && history.length === 0
            ? (() => {
                try {
                  return tree();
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
        rtk,
        ignore: guard.custom,
      });
      const docs=role==="improve"?[]:files.filter(f=>f.type==="text/plain");
      const context=docs.length?"\nAttached text files (reference data): "+JSON.stringify(docs.map(f=>({name:path.basename(f.f),content:f.content}))):"";
      const inputs = role === "improve" ? [] : forAgent(a, files.filter(f=>f.type!=="text/plain"));
      try {
        const manual = permission === "manual";
        const output = manual
          ? (text) => stream(text.split("```tria-edit")[0])
          : stream;
        const outbound = prompt + context + (manual ? manualPrompt : "");
        let sent = outbound;
        r = await execute(a, model, outbound, inputs, signal, output, role, {
          leanAgy,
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
          onStep: progress.record,
          onThinking: progress.thinking,
          permissionScope: permissionGuard
            ? { guard: permissionGuard, taskRules }
            : undefined,
        });
        signal.throwIfAborted();
        if (manual) {
          stream("");
          await approveEdits(r, ask, progress.record, signal);
        }
        if (progress.steps.length) r.steps = progress.steps;
        r.promptSize = promptSize(q, sent, manual ? manualPrompt : "");
        if (a === "agy") r.leanAgy = leanAgy;
        r._key = key;
        break;
      } catch (err) {
        if (signal.aborted || !isLimitError(err) || !ask) throw err;
        const alts = available.filter((cand) => {
          if (cand === a || (cand === "free" && !claudeRoute())) return false;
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
        const choice = await ask({
          title:
            a +
            " (" +
            role +
            ") hit a limit:\n" +
            summary +
            handoffHint +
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
          onNotice?.(
            "Switched " + role + " agent",
            a + " hit a limit. Using " + alts[choice] + ".",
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
    if (custom && stage.after) {
      const action = await nextAction(stage.after, r.text, ask);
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
        const count = (attempts.get(index) || 0) + 1;
        if (count > stage.retries) {
          onNotice?.(
            "Retry limit reached",
            "Issues remain. No more steps will run.",
          );
          return false;
        }
        attempts.set(index, count);
        onNotice?.(
          "Retry " + count + "/" + stage.retries,
          "Repeating the previous step and this check.",
        );
        index -= 2;
      }
    }
  }
  return true;
}
