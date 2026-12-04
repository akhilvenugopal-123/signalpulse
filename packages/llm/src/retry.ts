import { LLMError } from "./errors";
import type { LLMProvider } from "./types";

export interface RetryOptions {
  /** Total attempts, including the first. Default 3. */
  maxAttempts?: number;
  /** First backoff delay; doubles each retry. Default 1 s. */
  baseDelayMs?: number;
  /**
   * Never wait longer than this. A provider asking for more fails fast instead. Default 65 s:
   * Gemini's rate-limit windows are a minute long, and it asks for waits up to about that.
   */
  maxDelayMs?: number;
  /** Injected in tests so they don't really wait. */
  sleep?: (ms: number) => Promise<void>;
  /** Called before each wait, e.g. to log "rate limited, retrying in 4 s". */
  onRetry?: (info: { attempt: number; delayMs: number; error: LLMError }) => void;
}

const defaultSleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** Exponential backoff with jitter: 1 s, 2 s, 4 s... each scaled by a random 50-100%. */
export function backoffDelay(attempt: number, baseDelayMs: number, random = Math.random): number {
  return Math.round(baseDelayMs * 2 ** (attempt - 1) * (0.5 + random() * 0.5));
}

/**
 * Calls `fn`, retrying rate limits and outages. Only LLMErrors the adapter marked retryable are
 * retried; a bad key, an unknown model or a used-up daily quota fail at once.
 */
export async function retryCall<T>(fn: () => Promise<T>, options: RetryOptions = {}): Promise<T> {
  const maxAttempts = options.maxAttempts ?? 3;
  const baseDelayMs = options.baseDelayMs ?? 1_000;
  const maxDelayMs = options.maxDelayMs ?? 65_000;
  const sleep = options.sleep ?? defaultSleep;

  for (let attempt = 1; ; attempt++) {
    try {
      return await fn();
    } catch (error) {
      if (!(error instanceof LLMError) || !error.retryable || attempt >= maxAttempts) {
        throw error;
      }
      const delayMs = error.retryAfterMs ?? backoffDelay(attempt, baseDelayMs);
      if (delayMs > maxDelayMs) throw error;
      options.onRetry?.({ attempt, delayMs, error });
      await sleep(delayMs);
    }
  }
}

/** Wraps a provider so every completion goes through retryCall. */
export function withRetry(provider: LLMProvider, options: RetryOptions = {}): LLMProvider {
  return {
    id: provider.id,
    modelFor: (role) => provider.modelFor(role),
    complete: (request) => retryCall(() => provider.complete(request), options),
  };
}
