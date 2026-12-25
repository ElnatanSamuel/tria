export function parseRateLimitHeaders(headers) {
  if (!headers || typeof headers.get !== "function") return null;
  const pick = (name) => {
    const v = headers.get(name);
    if (v === null || v === undefined || v === "") return undefined;
    return v;
  };
  const limitRequests = pick("x-ratelimit-limit-requests");
  const remainingRequests = pick("x-ratelimit-remaining-requests");
  const resetRequests = pick("x-ratelimit-reset-requests");
  const limitTokens = pick("x-ratelimit-limit-tokens");
  const remainingTokens = pick("x-ratelimit-remaining-tokens");
  const resetTokens = pick("x-ratelimit-reset-tokens");
  if (
    limitRequests === undefined &&
    remainingRequests === undefined &&
    limitTokens === undefined &&
    remainingTokens === undefined
  )
    return null;
  return {
    limitRequests: limitRequests !== undefined ? Number(limitRequests) : undefined,
    remainingRequests: remainingRequests !== undefined ? Number(remainingRequests) : undefined,
    resetRequests,
    limitTokens: limitTokens !== undefined ? Number(limitTokens) : undefined,
    remainingTokens: remainingTokens !== undefined ? Number(remainingTokens) : undefined,
    resetTokens,
  };
}

export async function fetchOpenRouterUsage({
  apiKey,
  managementKey = "",
  fetchImpl = fetch,
  signal,
}) {
  if (!apiKey) throw Error("OpenRouter API key is required.");
  const reqSignal = signal
    ? AbortSignal.any([signal, AbortSignal.timeout(10000)])
    : AbortSignal.timeout(10000);
  const res = await fetchImpl("https://openrouter.ai/api/v1/key", {
    method: "GET",
    headers: { Authorization: `Bearer ${apiKey}` },
    redirect: "error",
    signal: reqSignal,
  });
  if (!res.ok) {
    throw Error(`OpenRouter key check failed (HTTP ${res.status}).`);
  }
  const body = await res.json();
  const d = body?.data || {};
  const result = {
    provider: "openrouter",
    label: d.label || "",
    usage: Number(d.usage) || 0,
    usageDaily: Number(d.usage_daily) || 0,
    usageWeekly: Number(d.usage_weekly) || 0,
    usageMonthly: Number(d.usage_monthly) || 0,
    limit: d.limit ?? null,
    limitRemaining: d.limit_remaining ?? null,
    effectiveBudget: d.effective_budget ?? null,
    rateLimits: parseRateLimitHeaders(res.headers),
    accountRemaining: null,
  };
  if (managementKey) {
    const cRes = await fetchImpl("https://openrouter.ai/api/v1/credits", {
      method: "GET",
      headers: { Authorization: `Bearer ${managementKey}` },
      redirect: "error",
      signal: reqSignal,
    });
    if (cRes.ok) {
      const cBody = await cRes.json();
      const totalCredits = Number(cBody?.data?.total_credits);
      const totalUsage = Number(cBody?.data?.total_usage);
      if (Number.isFinite(totalCredits) && Number.isFinite(totalUsage)) {
        result.accountRemaining = Math.max(0, totalCredits - totalUsage);
      }
    }
  }
  return result;
}

export function localUsage() {
  return {
    provider: "local",
    costUsd: 0,
    unlimited: true,
  };
}
