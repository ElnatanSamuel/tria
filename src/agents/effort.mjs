import { account } from "./account.mjs";
import { envFor } from "./profiles.mjs";
import { execTool } from "../core/process.mjs";

const cache = new Map();
async function cached(key, load) {
  const item = cache.get(key);
  if (item && Date.now() - item.at < 120000) return item.value;
  const value=load();
  cache.set(key,{at:Date.now(),value});
  try{return await value}
  catch(error){
    if(cache.get(key)?.value===value)cache.delete(key);
    throw error;
  }
}
export const codexModels = () =>
  cached("codex", async () => (await account("model/list")).data);
export function codexLevels(rows, model) {
  const row = rows.find((r) =>
    model ? r.model === model || r.id === model : r.isDefault,
  );
  return (row?.supportedReasoningEfforts || [])
    .map((e) => e.reasoningEffort)
    .filter(Boolean);
}
export function cliLevels(help) {
  const part =
    help.match(/--effort\b[^\n]*(?:\n[ \t]+(?!-)[^\n]*){0,2}/)?.[0] || "";
  return [
    ...new Set(
      part.match(
        /\b(?:none|minimal|low|medium|high|xhigh|max|ultra|persistent)\b/g,
      ) || [],
    ),
  ];
}
export function agyLevels(ids, model) {
  const suffix = /-(none|minimal|low|medium|high|xhigh|max|ultra|persistent)$/;
  const base = model.replace(suffix, "");
  return [
    ...new Set(
      ids
        .filter((id) => !base || id.replace(suffix, "") === base)
        .map((id) => id.match(suffix)?.[1])
        .filter(Boolean),
    ),
  ];
}
export async function agyModels() {
  return cached("agy", async () => {
    const { stdout } = await execTool("agy", ["models"], {
      env: envFor("agy"),
      timeout: 15000,
    });
    return [
      ...new Set(stdout.match(/\b(?:gemini|claude|gpt)-[\w.-]+/gi) || []),
    ];
  });
}
export async function levels(a, model = "") {
  if (a === "api") return ["low", "medium", "high"];
  if (a === "codex") return codexLevels(await codexModels(), model);
  if (a === "agy") return agyLevels(await agyModels(), model);
  if (!["claude", "free", "gemini"].includes(a)) return [];
  return cached(a, async () => {
    const { stdout, stderr } = await execTool(
      a === "free" ? "claude" : a,
      ["--help"],
      { env: envFor(a), timeout: 6000 },
    );
    return cliLevels(stdout + "\n" + stderr);
  });
}
export const effortKey = (a, model) => JSON.stringify([a, model || ""]);
export const savedEffort = (db, a, model) =>
  db.efforts?.[effortKey(a, model)] || "";
export const effortLabel = (value) => (value ? " · " + value : "");
