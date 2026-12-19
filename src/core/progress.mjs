// Stage-local UI events. Never add them to the provider prompt or handoff.
export function stageProgress(notify) {
  const steps = [];
  function record(step) {
    if (!step?.title) return;
    const last = steps.at(-1);
    if (step.title === "Thinking" && last?.title === "Thinking") {
      if (!step.detail) return;
      const next = {
        ...last,
        detail: step.append ? last.detail + step.detail : step.detail,
      };
      if (next.detail === last.detail) return;
      steps[steps.length - 1] = next;
      notify?.(next, true);
      return;
    }
    if (step.eventId) {
      const i = steps.findLastIndex((s) => s.eventId === step.eventId);
      if (i >= 0) {
        steps[i] = step;
        notify?.(step, true, i);
        return;
      }
    }
    steps.push(step);
    notify?.(step, false);
  }
  return {
    steps,
    record,
    thinking: (detail = "", append = false) =>
      record({ title: "Thinking", detail, append }),
  };
}
