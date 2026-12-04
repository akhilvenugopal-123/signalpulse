import type { LLMProvider } from "./types";

export interface RateLimitOptions {
  /** Most requests to start in any 60-second window. */
  requestsPerMinute: number;
  /** Injected in tests. */
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
  /** Called when a request has to wait for a free slot. */
  onWait?: (delayMs: number) => void;
}

const defaultSleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/**
 * Paces requests to stay under a requests-per-minute quota (Gemini's free tier counts RPM per
 * model). Parallel agents share one limiter, so five researchers running at once still send
 * requests at a pace the quota allows, instead of all failing with 429s and retrying together.
 *
 * A sliding window: a request may start when fewer than `requestsPerMinute` started in the last
 * 60 s; otherwise it waits until the oldest of those is a minute old. Callers queue in order.
 */
export function withRateLimit(provider: LLMProvider, options: RateLimitOptions): LLMProvider {
  const acquire = createRateLimiter(options);
  return {
    id: provider.id,
    modelFor: (role) => provider.modelFor(role),
    async complete(request) {
      await acquire();
      return provider.complete(request);
    },
  };
}

/**
 * The limiter on its own: call the returned function before each request; it resolves when the
 * request may start. Used by withRateLimit and by the embedding adapters.
 */
export function createRateLimiter(options: RateLimitOptions): () => Promise<void> {
  const limit = Math.max(1, Math.floor(options.requestsPerMinute));
  const now = options.now ?? Date.now;
  const sleep = options.sleep ?? defaultSleep;
  const started: number[] = [];
  let queue: Promise<void> = Promise.resolve();

  /** Resolves when this caller may send; the chain keeps callers in arrival order. */
  return function acquire(): Promise<void> {
    const turn = queue.then(async () => {
      for (;;) {
        const windowStart = now() - 60_000;
        while (started.length > 0 && started[0]! <= windowStart) started.shift();
        if (started.length < limit) {
          started.push(now());
          return;
        }
        const delayMs = started[0]! - windowStart + 1;
        options.onWait?.(delayMs);
        await sleep(delayMs);
      }
    });
    queue = turn.catch(() => {});
    return turn;
  };
}
