export const conditions = {
  always: "Continue normally",
  ask: "Ask me whether to continue",
  stopPass: "Stop if clean · otherwise continue",
  stopFail: "Stop on issues · otherwise continue",
  skipPass: "Skip next step if clean",
  skipFail: "Skip next step on issues",
  retry: "On issues repeat previous step + this check",
};

export function conditionFields(step) {
  if (!step.after || step.after === "always") return {};
  if (!Object.hasOwn(conditions, step.after))
    throw Error("Unknown workflow condition.");
  if (step.after !== "retry") return { after: step.after };
  if (![1, 2, 3].includes(step.retries)) throw Error("Choose 1–3 retries.");
  return { after: "retry", retries: step.retries };
}

export async function nextAction(after, text, ask, evidence) {
  if (!after || after === "always") return "continue";
  if (after === "ask")
    return (
      ["stop", "continue", "skip"][
        await ask({
          title: "Workflow · next action",
          items: ["Stop", "Continue", "Skip next step"],
        })
      ] || "stop"
    );
  let pass;
  if (evidence && typeof evidence.status === "string") {
    // Real command evidence overrides any model-reported TRIA_PASS/TRIA_FAIL.
    if (evidence.status === "passed") pass = true;
    else if (evidence.status === "failed") pass = false;
    else return "stop";
  } else {
    const verdict = text.trim().split(/\r?\n/).at(-1).trim();
    pass = verdict === "TRIA_PASS";
    if (!pass && verdict !== "TRIA_FAIL") {
      const pick = await ask({
        title: "No clear verdict · how should this step count?",
        details: text.slice(-600),
        items: ["Stop workflow", "Clean", "Issues found"],
      });
      if (pick !== 1 && pick !== 2) return "stop";
      pass = pick === 1;
    }
  }
  if (after === "retry") return pass ? "continue" : "retry";
  if (after.endsWith(pass ? "Pass" : "Fail"))
    return after.startsWith("skip") ? "skip" : "stop";
  return "continue";
}
