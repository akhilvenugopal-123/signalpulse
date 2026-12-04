import { describe, expect, it } from "vitest";

import { LLMError } from "./errors";
import { withModelFallback } from "./fallback";
import { createFakeProvider } from "./testing";
import type { CompletionRequest } from "./types";

const ask = (role: "fast" | "strong"): CompletionRequest => ({
  role,
  messages: [{ role: "user", content: "hi" }],
});
const unavailable = () =>
  new LLMError("unavailable", "Gemini is unavailable (504)", { provider: "gemini" });

describe("withModelFallback", () => {
  it("answers a strong request with the fast model when the strong one is unavailable", async () => {
    const inner = createFakeProvider([unavailable(), "from fast"]);
    const fallbacks: string[] = [];
    const provider = withModelFallback(inner, {
      onFallback: ({ from, to }) => fallbacks.push(`${from} -> ${to}`),
    });
    const result = await provider.complete(ask("strong"));
    expect(result.text).toBe("from fast");
    expect(result.model).toBe("fake-fast");
    expect(inner.calls.map((c) => c.role)).toEqual(["strong", "fast"]);
    expect(fallbacks).toEqual(["fake-strong -> fake-fast"]);
  });

  it("opens the circuit: strong requests skip the strong model until the cooldown ends", async () => {
    let clock = 0;
    const inner = createFakeProvider([unavailable(), "a", "b", "c"]);
    const provider = withModelFallback(inner, { cooldownMs: 1_000, now: () => clock });
    await provider.complete(ask("strong"));
    clock = 500;
    await provider.complete(ask("strong"));
    clock = 1_500;
    await provider.complete(ask("strong"));
    expect(inner.calls.map((c) => c.role)).toEqual(["strong", "fast", "fast", "strong"]);
  });

  it("doesn't hide errors that another model wouldn't fix, or touch fast requests", async () => {
    const inner = createFakeProvider([
      new LLMError("auth", "bad key", { provider: "gemini" }),
      unavailable(),
    ]);
    const provider = withModelFallback(inner);
    await expect(provider.complete(ask("strong"))).rejects.toThrow(/bad key/);
    await expect(provider.complete(ask("fast"))).rejects.toThrow(/504/);
    expect(inner.calls.map((c) => c.role)).toEqual(["strong", "fast"]);
  });

  it("does nothing when both roles use the same model", async () => {
    const inner = createFakeProvider([unavailable()], { fast: "qwen3:4b", strong: "qwen3:4b" });
    await expect(withModelFallback(inner).complete(ask("strong"))).rejects.toThrow(/504/);
    expect(inner.calls).toHaveLength(1);
  });
});
