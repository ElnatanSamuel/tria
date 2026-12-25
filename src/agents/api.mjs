import dns from "node:dns/promises";
import { questions } from "./interaction.mjs";
import { isLoopbackHost } from "./registry.mjs";

async function assertLocalOnly(urlString, localOnly) {
  if (!localOnly) return;
  const { hostname } = new URL(urlString);
  const host = hostname.replace(/^\[|\]$/g, "");
  if (isLoopbackHost(host)) return;
  let records;
  try {
    records = await dns.lookup(host, { all: true });
  } catch {
    throw Error("Local-only privacy mode blocks remote API requests.");
  }
  if (!records.length || !records.every((r) => isLoopbackHost(r.address)))
    throw Error("Local-only privacy mode blocks remote API requests.");
}

// One private connection per CLI process or desktop worker. Never put this
// object in the project database, a provider subprocess, or a UI snapshot.
let connection;
export function configureApi({ base, model, key }) {
  let url;
  try {
    url = new URL(base);
  } catch {
    throw Error("Enter a valid API base URL.");
  }
  const loopback = isLoopbackHost(url.hostname);
  if (
    (url.protocol !== "https:" && !(loopback && url.protocol === "http:")) ||
    url.username ||
    url.password ||
    url.search ||
    url.hash
  )
    throw Error(
      "Use HTTPS or local loopback HTTP without credentials, queries or fragments.",
    );
  const cleanPath = url.pathname.replace(/\/+$/, "");
  const kind = /\/(?:images|videos)\/generations$/.test(cleanPath)
    ? cleanPath.includes("/videos/")
      ? "video"
      : "image"
    : "chat";
  url.pathname =
    kind === "chat"
      ? cleanPath.replace(/\/chat\/completions$/, "") + "/chat/completions"
      : cleanPath;
  if (
    typeof key !== "string" ||
    (!loopback && !key) ||
    !/^[!-~]{0,4096}$/.test(key)
  )
    throw Error(
      "Enter an API key without spaces. Only local servers can omit it.",
    );
  if (typeof model !== "string" || !/^[\w.:/@+-]{1,200}$/.test(model))
    throw Error("Enter the provider's model ID.");
  connection = { url: url.href, host: url.host, model, key, kind };
}
export const apiInfo = () =>
  connection && { host: connection.host, model: connection.model };
export function disconnectApi() {
  connection = undefined;
}

const ASK_USER_TOOL = {
  type: "function",
  function: {
    name: "ask_user",
    description:
      "Ask the user one or more clarifying questions with optional multiple-choice options before answering.",
    parameters: {
      type: "object",
      properties: {
        questions: {
          type: "array",
          items: {
            type: "object",
            properties: {
              question: { type: "string" },
              multiSelect: { type: "boolean" },
              isOther: { type: "boolean" },
              options: {
                type: "array",
                items: {
                  type: "object",
                  properties: {
                    label: { type: "string" },
                    description: { type: "string" },
                  },
                  required: ["label"],
                },
              },
            },
            required: ["question"],
          },
        },
      },
      required: ["questions"],
    },
  },
};

function sanitizeQuestions(raw) {
  if (!Array.isArray(raw)) return [];
  return raw
    .slice(0, 6)
    .filter((q) => q && typeof q.question === "string" && q.question.trim())
    .map((q) => ({
      question: q.question.trim().slice(0, 400),
      multiSelect: Boolean(q.multiSelect),
      isOther: q.isOther !== false,
      options: Array.isArray(q.options)
        ? q.options
            .slice(0, 12)
            .filter((o) => o && typeof o.label === "string" && o.label.trim())
            .map((o) => ({
              label: o.label.trim().slice(0, 120),
              ...(typeof o.description === "string" && o.description.trim()
                ? { description: o.description.trim().slice(0, 200) }
                : {}),
            }))
        : [],
    }));
}

async function postChat(current, payload, signal, localOnly = false) {
  await assertLocalOnly(current.url, localOnly);
  const timeout = AbortSignal.timeout(120000);
  let response;
  try {
    response = await fetch(current.url, {
      method: "POST",
      redirect: "error",
      signal: AbortSignal.any([signal, timeout]),
      headers: {
        "Content-Type": "application/json",
        ...(current.key ? { Authorization: "Bearer " + current.key } : {}),
      },
      body: JSON.stringify(payload),
    });
    if (!response.ok) {
      const errText = await response.text().catch(() => "");
      const hint = {
        401: "Check your API key.",
        403: "Check access and account balance.",
        404: "Check the base URL and model ID.",
        429: "Rate limit reached. Check your provider quota.",
      }[response.status];
      throw Object.assign(
        Error(
          "API HTTP " +
            response.status +
            ". " +
            (hint || "Check Chat Completions compatibility."),
        ),
        { publicApi: true, status: response.status, detail: errText },
      );
    }
    const chunks = [];
    let size = 0;
    const maxBytes = current.kind === "chat" ? 8 * 1024 * 1024 : 24 * 1024 * 1024;
    for await (const chunk of response.body) {
      size += chunk.length;
      if (size > maxBytes)
        throw Object.assign(Error("API response exceeded size limit."), {
          publicApi: true,
        });
      chunks.push(chunk);
    }
    return JSON.parse(Buffer.concat(chunks).toString());
  } catch (e) {
    signal.throwIfAborted();
    if (e.publicApi) throw e;
    throw Error(
      timeout.aborted
        ? "API request timed out."
        : "API connection or response failed. Check the endpoint, TLS and Chat Completions support.",
    );
  }
}

function extractMediaResponse(body) {
  const parts = [];
  const pushImage = (url, alt = "Generated image") => {
    if (typeof url === "string" && url.trim())
      parts.push(`![${alt}](${url.trim()})`);
  };
  const pushVideo = (url, label = "Generated video") => {
    if (typeof url === "string" && url.trim())
      parts.push(`[${label}](${url.trim()})`);
  };
  if (Array.isArray(body?.data)) {
    for (const item of body.data) {
      if (item?.revised_prompt) parts.push(String(item.revised_prompt));
      if (item?.b64_json)
        pushImage(`data:image/png;base64,${item.b64_json}`);
      else if (item?.url) {
        if (/\.(mp4|webm|mov|m4v)(?:$|\?)/i.test(item.url) || item.mime_type?.startsWith("video/"))
          pushVideo(item.url);
        else pushImage(item.url);
      }
    }
  }
  if (typeof body?.video_url === "string") pushVideo(body.video_url);
  if (typeof body?.image_url === "string") pushImage(body.image_url);
  const msg = body?.choices?.[0]?.message;
  if (typeof msg?.content === "string" && msg.content.trim()) {
    parts.push(msg.content);
  } else if (Array.isArray(msg?.content)) {
    for (const part of msg.content) {
      if (part?.type === "text" && typeof part.text === "string" && part.text.trim())
        parts.push(part.text);
      else if (part?.type === "image_url")
        pushImage(part.image_url?.url || part.url);
      else if (part?.type === "video_url")
        pushVideo(part.video_url?.url || part.url);
      else if (part?.inlineData?.data && part.inlineData.mimeType) {
        const uri = `data:${part.inlineData.mimeType};base64,${part.inlineData.data}`;
        if (part.inlineData.mimeType.startsWith("video/")) pushVideo(uri);
        else pushImage(uri);
      }
    }
  }
  if (Array.isArray(msg?.images)) {
    for (const img of msg.images)
      pushImage(img?.image_url?.url || img?.url || (img?.b64_json ? `data:image/png;base64,${img.b64_json}` : ""));
  }
  if (Array.isArray(msg?.videos)) {
    for (const vid of msg.videos)
      pushVideo(vid?.video_url?.url || vid?.url);
  }
  return parts.join("\n\n").trim();
}

export async function apiTurn(
  model,
  prompt,
  files,
  signal,
  { mode, ask, localOnly = false, effort = "" } = {},
) {
  const current = connection;
  if (!current)
    throw Error(
      "Configure a Chat Completions endpoint in Providers or launch tria --api.",
    );
  await assertLocalOnly(current.url, localOnly);
  if (mode !== "plan" || !ask)
    throw Error(
      "API requests require Plan or Manual with interactive confirmation.",
    );
  if (files.length) throw Error("API supports text attachments only.");
  model ||= current.model;
  if (!/^[\w.:/@+-]{1,200}$/.test(model)) throw Error("Invalid API model ID.");
  signal.throwIfAborted();
  const choice = await ask({
    title: "Send to " + current.host + " · " + model + "?",
    details:
      Buffer.byteLength(prompt).toLocaleString() +
      " bytes including request and any shared history, rules, filenames, workflow results and attached text. This may incur API charges.",
    items: ["Cancel", "Send once"],
    abortOnCancel: false,
  });
  if (choice !== 1 || current !== connection)
    throw Error("API request cancelled.");
  signal.throwIfAborted();

  if (current.kind === "image" || current.kind === "video") {
    const body = await postChat(
      current,
      { model, prompt },
      signal,
      localOnly,
    );
    const text = extractMediaResponse(body);
    if (!text)
      throw Error("Incomplete or unsupported API response. No changes applied.");
    return {
      a: "api",
      model,
      text: current.key ? text.replaceAll(current.key, "[hidden]") : text,
      usage: {},
    };
  }
  const messages = [{ role: "user", content: prompt }];
  let useTools = true;
  let useEffort = ["low", "medium", "high"].includes(effort) ? effort : "";
  let body;
  for (let round = 0; round < 5; round++) {
    try {
      body = await postChat(
        current,
        {
          model,
          messages,
          stream: false,
          ...(useEffort ? { reasoning_effort: useEffort } : {}),
          ...(useTools ? { tools: [ASK_USER_TOOL] } : {}),
        },
        signal,
        localOnly,
      );
    } catch (e) {
      // Local servers or older gateways may reject `tools` or `reasoning_effort`; retry without them.
      if (
        e.status === 400 &&
        ((useTools && /tool/i.test(e.detail || "")) ||
          (useEffort && /reasoning_effort|effort/i.test(e.detail || "")))
      ) {
        if (/tool/i.test(e.detail || "")) useTools = false;
        if (/reasoning_effort|effort/i.test(e.detail || "")) useEffort = "";
        body = await postChat(
          current,
          {
            model,
            messages,
            stream: false,
            ...(useEffort ? { reasoning_effort: useEffort } : {}),
            ...(useTools ? { tools: [ASK_USER_TOOL] } : {}),
          },
          signal,
          localOnly,
        );
      } else {
        throw e;
      }
    }

    const msg = body?.choices?.[0]?.message;
    const calls = Array.isArray(msg?.tool_calls) ? msg.tool_calls : [];
    const askCall = calls.find((c) => c?.function?.name === "ask_user");
    if (!askCall || round === 4) break;

    let parsed;
    try {
      parsed = JSON.parse(askCall.function.arguments || "{}");
    } catch {
      break;
    }
    const items = sanitizeQuestions(parsed?.questions);
    if (!items.length) break;

    const replies = await questions(items, ask);
    messages.push({
      role: "assistant",
      content: msg.content || "",
      tool_calls: calls,
    });
    for (const call of calls) {
      messages.push({
        role: "tool",
        tool_call_id: call.id,
        content:
          call === askCall
            ? JSON.stringify({
                answers: Object.fromEntries(
                  items.map((q, i) => [q.question, replies[i]]),
                ),
              })
            : JSON.stringify({ error: "Only ask_user is supported." }),
      });
    }
  }

  const result = body?.choices?.[0];
  const text = extractMediaResponse(body);
  if (
    !text ||
    result?.message?.tool_calls?.length ||
    (result?.finish_reason && result.finish_reason !== "stop")
  )
    throw Error("Incomplete or unsupported API response. No changes applied.");
  const count = (n) => (Number.isSafeInteger(n) && n >= 0 ? n : undefined);
  const u = body.usage;
  return {
    a: "api",
    model,
    text: current.key ? text.replaceAll(current.key, "[hidden]") : text,
    usage: {
      input_tokens: count(u?.prompt_tokens),
      output_tokens: count(u?.completion_tokens),
      cached_input_tokens: count(u?.prompt_tokens_details?.cached_tokens),
      total_tokens: count(u?.total_tokens),
    },
  };
}
