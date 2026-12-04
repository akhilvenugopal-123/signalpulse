import { LLMError, type LLMErrorKind } from "./errors";
import type { LLMProvider } from "./types";

export interface FallbackOptions {
  /**
   * After the strong model fails, send strong requests straight to the fast model for this long
   * before trying the strong one again. Default 5 minutes.
   */
  cooldownMs?: number;
  /** Injected in tests. */
  now?: () => number;
  /** Called when a request is moved to the fast model because the strong one failed. */
  onFallback?: (info: { from: string; to: string; error: LLMError }) => void;
}

/** Failures that say "this model can't serve you right now", not "your request is wrong". */
const FALLBACK_KINDS: ReadonlySet<LLMErrorKind> = new Set([
  "unavailable",
  "rate_limit",
  "quota_exhausted",
  "model_not_found",
]);

/**
 * Model fallback with a circuit breaker. When the strong model is overloaded, out of quota or
 * gone, the same request goes to the fast model instead of failing the task. Once that has
 * happened, strong requests skip the strong model for a cooldown (the circuit is "open"), so a
 * model that takes a minute to time out costs one minute, not a minute per call.
 *
 * The result's `model` says which model really answered, so nothing pretends otherwise.
 */
export function withModelFallback(
  provider: LLMProvider,
  options: FallbackOptions = {},
): LLMProvider {
  const cooldownMs = options.cooldownMs ?? 5 * 60_000;
  const now = options.now ?? Date.now;
  let openUntil = 0;

  return {
    id: provider.id,
    modelFor: (role) => provider.modelFor(role),
    async complete(request) {
      const differs = provider.modelFor("strong") !== provider.modelFor("fast");
      if (request.role !== "strong" || !differs) return provider.complete(request);
      if (now() < openUntil) return provider.complete({ ...request, role: "fast" });
      try {
        return await provider.complete(request);
      } catch (error) {
        if (!(error instanceof LLMError) || !FALLBACK_KINDS.has(error.kind)) throw error;
        openUntil = now() + cooldownMs;
        options.onFallback?.({
          from: provider.modelFor("strong"),
          to: provider.modelFor("fast"),
          error,
        });
        return provider.complete({ ...request, role: "fast" });
      }
    },
  };
}
