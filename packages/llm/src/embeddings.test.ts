import { describe, expect, it } from "vitest";

import { batches, cosineSimilarity, normalizeVector } from "./embeddings";
import { LLMError } from "./errors";
import { retryCall } from "./retry";
import { createFakeEmbedder } from "./testing";

describe("vector helpers", () => {
  it("normalizes to unit length and leaves a zero vector alone", () => {
    const v = normalizeVector([3, 4]);
    expect(v[0]).toBeCloseTo(0.6);
    expect(v[1]).toBeCloseTo(0.8);
    expect(normalizeVector([0, 0])).toEqual([0, 0]);
  });

  it("computes cosine similarity and refuses vectors of different sizes", () => {
    expect(cosineSimilarity([1, 0], [1, 0])).toBeCloseTo(1);
    expect(cosineSimilarity([1, 0], [0, 1])).toBeCloseTo(0);
    expect(cosineSimilarity([1, 1], [2, 2])).toBeCloseTo(1);
    expect(() => cosineSimilarity([1], [1, 2])).toThrow(/sizes differ/);
  });

  it("splits into batches", () => {
    expect(batches([1, 2, 3, 4, 5], 2)).toEqual([[1, 2], [3, 4], [5]]);
    expect(batches([], 2)).toEqual([]);
  });
});

describe("fake embedder", () => {
  it("is deterministic and ranks texts that share words higher", async () => {
    const embedder = createFakeEmbedder(256);
    const [query, close, far] = await embedder.embed(
      [
        "SOC 2 for a helpdesk selling to US retail",
        "Helpdesk vendor passed SOC 2 and won a US retail chain",
        "Telehealth clinics and HIPAA",
      ],
      "document",
    );
    expect(cosineSimilarity(query!, close!)).toBeGreaterThan(cosineSimilarity(query!, far!));
    const [again] = await embedder.embed(["SOC 2 for a helpdesk selling to US retail"], "query");
    expect(again).toEqual(query);
    expect(embedder.calls.map((c) => c.task)).toEqual(["document", "query"]);
  });
});

describe("retryCall", () => {
  it("retries retryable errors for any call, not just completions", async () => {
    let calls = 0;
    const result = await retryCall(
      async () => {
        calls++;
        if (calls === 1) throw new LLMError("rate_limit", "slow down", { provider: "gemini" });
        return [[1, 0]];
      },
      { sleep: async () => {} },
    );
    expect(result).toEqual([[1, 0]]);
    expect(calls).toBe(2);
  });

  it("doesn't retry an auth error", async () => {
    let calls = 0;
    await expect(
      retryCall(async () => {
        calls++;
        throw new LLMError("auth", "bad key", { provider: "gemini" });
      }),
    ).rejects.toThrow(/bad key/);
    expect(calls).toBe(1);
  });
});
