import { describe, expect, it } from "vitest";

import { withRateLimit } from "./rate-limit";
import { createFakeProvider } from "./testing";

describe("withRateLimit", () => {
  it("lets N requests through per minute and makes the next one wait for a free slot", async () => {
    let clock = 0;
    const waits: number[] = [];
    const provider = withRateLimit(createFakeProvider(["a", "b", "c", "d"]), {
      requestsPerMinute: 2,
      now: () => clock,
      sleep: async (ms) => {
        waits.push(ms);
        clock += ms;
      },
    });
    const request = { role: "fast" as const, messages: [{ role: "user" as const, content: "hi" }] };

    clock = 0;
    await provider.complete(request);
    clock = 10_000;
    await provider.complete(request);
    // Third request at 20 s: two already started in the last minute, so it waits until 60 s.
    clock = 20_000;
    const third = await provider.complete(request);
    expect(third.text).toBe("c");
    expect(waits).toEqual([40_001]);
    // The window now holds the 10 s and 60 s requests, so the fourth waits until 70 s.
    await provider.complete(request);
    expect(waits).toEqual([40_001, 10_000]);
  });

  it("serves parallel callers in order, all through the same window", async () => {
    let clock = 0;
    const provider = withRateLimit(createFakeProvider(["1", "2", "3"]), {
      requestsPerMinute: 2,
      now: () => clock,
      sleep: async (ms) => {
        clock += ms;
      },
    });
    const request = { role: "fast" as const, messages: [{ role: "user" as const, content: "hi" }] };
    const replies = await Promise.all([1, 2, 3].map(() => provider.complete(request)));
    expect(replies.map((r) => r.text)).toEqual(["1", "2", "3"]);
    expect(clock).toBe(60_001);
  });
});
