import { ApiError } from "@google/genai";
import { describe, expect, it } from "vitest";

import { toGeminiError } from "./gemini";
import { toOllamaError } from "./ollama";

const gemini = (status: number, message: string) =>
  toGeminiError(new ApiError({ status, message }), "gemini-test");

describe("toGeminiError", () => {
  it("turns a per-minute 429 into a retryable rate_limit with Gemini's suggested wait", () => {
    const error = gemini(
      429,
      '{"error":{"code":429,"details":[{"quotaId":"GenerateRequestsPerMinutePerProjectPerModel-FreeTier"},{"retryDelay":"37s"}]}}',
    );
    expect(error).toMatchObject({ kind: "rate_limit", status: 429, retryAfterMs: 37_000 });
    expect(error.retryable).toBe(true);
  });

  it("treats a used-up daily quota as final", () => {
    const error = gemini(429, '{"quotaId":"GenerateRequestsPerDayPerProjectPerModel-FreeTier"}');
    expect(error.kind).toBe("quota_exhausted");
    expect(error.retryable).toBe(false);
  });

  it("maps key, model and server problems", () => {
    expect(gemini(400, "API key not valid. Please pass a valid API key.").kind).toBe("auth");
    expect(gemini(400, "Invalid JSON schema").kind).toBe("bad_request");
    expect(gemini(403, "Permission denied").kind).toBe("auth");
    expect(gemini(404, "models/x is not found").message).toMatch(/pnpm llm:models/);
    expect(gemini(503, "The model is overloaded").kind).toBe("unavailable");
  });

  it("shows Gemini's readable message instead of its raw JSON body", () => {
    const error = gemini(
      503,
      '{"error":{"code":503,"message":"This model is currently experiencing high demand.","status":"UNAVAILABLE"}}',
    );
    expect(error.message).toBe(
      "Gemini is unavailable (503): This model is currently experiencing high demand.",
    );
  });

  it("treats a request that got no HTTP answer as unavailable", () => {
    expect(toGeminiError(new TypeError("fetch failed"), "gemini-test").kind).toBe("unavailable");
  });
});

describe("toOllamaError", () => {
  const host = "http://127.0.0.1:11434";

  it("tells you to pull a missing model", () => {
    const missing = Object.assign(new Error('model "qwen3:4b" not found, try pulling it first'), {
      status_code: 404,
    });
    const error = toOllamaError(missing, "qwen3:4b", host);
    expect(error.kind).toBe("model_not_found");
    expect(error.message).toContain("ollama pull qwen3:4b");
  });

  it("tells you to start Ollama when nothing is listening", () => {
    const error = toOllamaError(new TypeError("fetch failed"), "qwen3:4b", host);
    expect(error.kind).toBe("unavailable");
    expect(error.message).toContain(host);
    expect(error.retryable).toBe(true);
  });

  it("maps 400 and 500 responses", () => {
    const withStatus = (status_code: number) => Object.assign(new Error("boom"), { status_code });
    expect(toOllamaError(withStatus(400), "m", host).kind).toBe("bad_request");
    expect(toOllamaError(withStatus(500), "m", host).kind).toBe("unavailable");
  });
});
