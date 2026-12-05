import { describe, expect, it } from "vitest";

import {
  completionKey,
  emptyCassette,
  parseCassette,
  recordingEmbedder,
  recordingProvider,
  ReplayMissError,
  replayEmbedder,
  replayProvider,
} from "./replay";
import { createFakeEmbedder, createFakeProvider } from "./testing";
import type { CompletionRequest } from "./types";

const ask = (content: string, extra: Partial<CompletionRequest> = {}): CompletionRequest => ({
  role: "fast",
  system: "You are terse.",
  messages: [{ role: "user", content }],
  ...extra,
});

describe("record and replay", () => {
  it("replays recorded answers by request, in any order, without the model", async () => {
    const live = createFakeProvider(["four", { toolCalls: [{ name: "lookup", args: { q: 1 } }] }]);
    const cassette = emptyCassette(live);
    const recorder = recordingProvider(live, cassette);
    await recorder.complete(ask("2+2?"));
    await recorder.complete(
      ask("look it up", { tools: [{ name: "lookup", description: "", parameters: {} }] }),
    );

    // Through JSON, as it's saved to disk.
    const replay = replayProvider(parseCassette(JSON.parse(JSON.stringify(cassette))));
    const second = await replay.complete(
      ask("look it up", { tools: [{ name: "lookup", description: "", parameters: {} }] }),
    );
    const first = await replay.complete(ask("2+2?"));
    expect(first.text).toBe("four");
    expect(second.toolCalls).toEqual([{ id: "fake_call_1", name: "lookup", args: { q: 1 } }]);
    expect(replay.modelFor("fast")).toBe("fake-fast");
    expect(live.calls).toHaveLength(2); // the model was only called while recording
  });

  it("serves a repeated request its answers in the recorded order, then misses", async () => {
    const live = createFakeProvider(["first", "second"]);
    const cassette = emptyCassette(live);
    const recorder = recordingProvider(live, cassette);
    await recorder.complete(ask("again"));
    await recorder.complete(ask("again"));
    const replay = replayProvider(cassette);
    expect((await replay.complete(ask("again"))).text).toBe("first");
    expect((await replay.complete(ask("again"))).text).toBe("second");
    await expect(replay.complete(ask("again"))).rejects.toThrow("asked 3 times, recorded 2");
  });

  it("misses when anything the model would see changed, and says so", async () => {
    const live = createFakeProvider(["ok"]);
    const cassette = emptyCassette(live);
    await recordingProvider(live, cassette).complete(ask("hello"));
    const replay = replayProvider(cassette);
    await expect(
      replay.complete(ask("hello", { system: "You are chatty." })),
    ).rejects.toBeInstanceOf(ReplayMissError);
    await expect(replay.complete(ask("hello", { temperature: 0.9 }))).rejects.toThrow(
      /^No recorded answer for this model request \(fast model, system "You are terse\."/,
    );
    expect(replay.misses).toHaveLength(2);
  });

  it("keys requests by content, not key order or the abort signal", async () => {
    const a = await completionKey({ role: "fast", messages: [], temperature: 0, system: "s" });
    const b = await completionKey({
      system: "s",
      temperature: 0,
      messages: [],
      role: "fast",
      signal: new AbortController().signal,
    });
    expect(a).toBe(b);
  });

  it("doesn't record failed calls", async () => {
    const live = createFakeProvider([new Error("429")]);
    const cassette = emptyCassette(live);
    await expect(recordingProvider(live, cassette).complete(ask("x"))).rejects.toThrow("429");
    expect(cassette.completions).toEqual({});
  });

  it("replays embeddings per text, however the texts are batched", async () => {
    const live = createFakeEmbedder(8);
    const cassette = emptyCassette(createFakeProvider([]), live);
    const recorded = await recordingEmbedder(live, cassette).embed(
      ["alpha one", "beta two"],
      "document",
    );
    const replay = replayEmbedder(cassette);
    expect(replay.model).toBe("fake-embedding");
    expect(await replay.embed(["beta two"], "document")).toEqual([recorded[1]]);
    await expect(replay.embed(["beta two"], "query")).rejects.toBeInstanceOf(ReplayMissError);
  });

  it("rejects files that aren't recordings", () => {
    expect(() => parseCassette({ hello: 1 })).toThrow("Not a SignalPulse recording");
  });
});
