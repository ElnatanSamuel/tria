import { runAcpTurn } from "./acp.mjs";
import { permissionReply } from "./agy-turn.mjs";

export function geminiAcpArgs(model, mode) {
  const args = ["--experimental-acp"];
  if (model) args.push("--model", model);
  if (mode === "full") args.push("--yolo");
  return args;
}

export async function geminiTurn({ model, mode, ...rest }) {
  return runAcpTurn({
    agent: "gemini",
    label: "Gemini",
    args: geminiAcpArgs(model, mode),
    model: model || "",
    defaultModel: "auto",
    mode,
    modeMap: { plan: "plan", edits: "autoEdit", auto: "autoEdit", full: "yolo" },
    permissionReply,
    missingSessionCode: "GEMINI_SESSION_MISSING",
    ignoreMissingSetMode: true,
    ...rest,
  });
}
