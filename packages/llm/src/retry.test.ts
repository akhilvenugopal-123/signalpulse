import { describe, expect, it } from "vitest";

import { LLMError } from "./errors";
import { backoffDelay, withRetry, type RetryOptions } from "./retry";
import { createFakeProvider, type FakeReply } from "./testing";

const request = { role: "fast" as const, messages: [{ role: "user" as const, content: "hi" }] };

function setup(replies: FakeReply[], options: RetryOptions = {}) {
  const fake = createFakeProvider(replies);
  const waits: number[] = [];
  const provider = withRetry(fake, {
    sleep: async (ms) => {
      waits.push(ms);
    },
    ...options,
  });
  return { fake, provider, waits };
}

const rateLimited = (retryAfterMs?: number) =>
  new LLMError("rate_limit", "slow down", { provider: "gemini", status: 429, retryAfterMs });

describe("withRetry", () => {
  it("waits as long as the provider asks, then succeeds", async () => {
    const seen: number[] = [];
    const { provider, waits } = setup([rateLimited(7_000), "ok"], {
      onRetry: ({ delayMs }) => seen.push(delayMs),
    });

    expect((await provider.complete(request)).text).toBe("ok");
    expect(waits).toEqual([7_000]);
    expect(seen).toEqual([7_000]);
  });

  it("backs off exponentially when the provider gives no wait time", async () => {
    const { provider, waits } = setup([rateLimited(), rateLimited(), "ok"], { baseDelayMs: 100 });

    await provider.complete(request);
    expect(waits).toHaveLength(2);
    expect(waits[0]).toBeGreaterThanOrEqual(50);
    expect(waits[0]).toBeLessThanOrEqual(100);
    expect(waits[1]).toBeGreaterThanOrEqual(100);
    expect(waits[1]).toBeLessThanOrEqual(200);
  });

  it.each(["auth", "quota_exhausted", "model_not_found", "bad_request", "invalid_output"] as const)(
    "does not retry %s errors",
    async (kind) => {
      const { fake, provider, waits } = setup([new LLMError(kind, kind), "ok"]);
      await expect(provider.complete(request)).rejects.toMatchObject({ kind });
      expect(fake.calls).toHaveLength(1);
      expect(waits).toEqual([]);
    },
  );

  it("gives up after maxAttempts", async () => {
    const { fake, provider } = setup([rateLimited(), rateLimited(), rateLimited(), "ok"], {
      maxAttempts: 3,
    });
    await expect(provider.complete(request)).rejects.toMatchObject({ kind: "rate_limit" });
    expect(fake.calls).toHaveLength(3);
  });

  it("fails fast instead of waiting longer than maxDelayMs", async () => {
    const { fake, provider, waits } = setup([rateLimited(90_000), "ok"], { maxDelayMs: 30_000 });
    await expect(provider.complete(request)).rejects.toMatchObject({ kind: "rate_limit" });
    expect(fake.calls).toHaveLength(1);
    expect(waits).toEqual([]);
  });

  it("passes non-LLM errors straight through", async () => {
    const { fake, provider } = setup([new TypeError("bug"), "ok"]);
    await expect(provider.complete(request)).rejects.toBeInstanceOf(TypeError);
    expect(fake.calls).toHaveLength(1);
  });
});

describe("backoffDelay", () => {
  it("doubles each attempt and applies 50-100% jitter", () => {
    expect(backoffDelay(1, 1_000, () => 1)).toBe(1_000);
    expect(backoffDelay(3, 1_000, () => 1)).toBe(4_000);
    expect(backoffDelay(3, 1_000, () => 0)).toBe(2_000);
  });
});
