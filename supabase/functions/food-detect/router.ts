export interface AiProvider<Input, Output> {
  id: string;
  dailyBudget: number;
  timeoutMs?: number;
  run(input: Input, signal: AbortSignal): Promise<Output>;
}

export class RateLimited extends Error {}

export async function routeAI<I, O>(
  providers: AiProvider<I, O>[],
  input: I,
  reserve: (id: string, budget: number) => Promise<boolean>,
  signal: AbortSignal,
  timeoutMs: number,
  report?: (event: { provider: string; status: string; ms: number }) => void,
) {
  let attempted = false;
  let limited = false;
  for (const provider of providers) {
    signal.throwIfAborted();
    // Count attempts across all isolates, including timeouts and invalid responses.
    const start = Date.now();
    const record = (status: string) => report?.({ provider: provider.id, status, ms: Date.now() - start });
    if (!await reserve(provider.id, provider.dailyBudget)) {
      record("budget_exhausted");
      continue;
    }
    signal.throwIfAborted();
    attempted = true;
    const attempt = AbortSignal.any([signal, AbortSignal.timeout(provider.timeoutMs ?? timeoutMs)]);
    try {
      const data = await provider.run(input, attempt);
      attempt.throwIfAborted();
      record("ok");
      return { data, provider: provider.id };
    } catch (error) {
      signal.throwIfAborted();
      limited ||= error instanceof RateLimited;
      const message = error instanceof Error ? error.message : "";
      const status = attempt.aborted ? "timeout" : error instanceof RateLimited ? "rate_limited"
        : /^Vision HTTP \d{3}$/.test(message) ? message
        : message === "Missing content" ? "empty_response"
        : /^(Invalid dish|Invalid foods|Model returned invalid JSON)/.test(message) ? "invalid_format"
        : "request_failed";
      record(status);
      console.warn("[AI] Failed", provider.id, status, Date.now() - start);
    }
  }
  const reason = limited ? "rate_limited" :
    providers.length && !attempted ? "daily_limit_reached" : "provider_unavailable";
  return { manual: true, reason } as const;
}
