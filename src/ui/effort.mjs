import { levels } from "../agents/effort.mjs";

export async function selectEffort(
  a,
  model,
  ask,
  current = "",
  requested = "",
  explicit = false,
) {
  if (requested === "default") return "";
  let choices;
  try {
    choices = await levels(a, model);
  } catch (e) {
    if (explicit || requested) throw e;
    return "";
  }
  if (!choices.length) {
    if (explicit || requested)
      throw Error(
        "No effort settings reported for " +
          a +
          " / " +
          (model || "default") +
          ".",
      );
    return "";
  }
  if (requested) {
    if (!choices.includes(requested))
      throw Error("Choose default or " + choices.join(", ") + ".");
    return requested;
  }
  const values = ["", ...choices.filter((c) => c !== current)];
  if (current && choices.includes(current)) values.unshift(current);
  const index = await ask({
    active: values.indexOf(current),
    title: a + " / " + (model || "default") + " · Reasoning effort",
    items: values.map(
      (v) => (v === current ? "● " : "  ") + (v || "Provider default"),
    ),
  });
  return values[index] || "";
}
