import { GoogleGenAI } from "@google/genai";

import { LLMError } from "../errors";
import type { LLMProvider, ModelRole } from "../types";

export interface GeminiSettings {
  apiKey: string;
  models: Record<ModelRole, string>;
  /** Per-request timeout. Default 60 s. */
  timeoutMs?: number;
}

/** Gemini API (Google AI Studio key) via the official @google/genai SDK. */
export function createGeminiProvider(settings: GeminiSettings): LLMProvider {
  const client = new GoogleGenAI({
    apiKey: settings.apiKey,
    httpOptions: {
      timeout: settings.timeoutMs ?? 60_000,
      // Retries happen in withRetry, the same way for every provider, so turn off the SDK's own.
      retryOptions: { attempts: 1 },
    },
  });

  return {
    id: "gemini",
    modelFor: (role) => settings.models[role],

    async complete(request) {
      const model = settings.models[request.role];
      const started = performance.now();

      let response;
      try {
        response = await client.models.generateContent({
          model,
          contents: request.messages.map((message) => ({
            role: message.role === "assistant" ? "model" : "user",
            parts: [{ text: message.content }],
          })),
          config: {
            systemInstruction: request.system,
            temperature: request.temperature,
            maxOutputTokens: request.maxOutputTokens,
            abortSignal: request.signal,
            // responseJsonSchema takes standard JSON Schema (responseSchema takes Google's own
            // OpenAPI-style subset), so the same schema works here and in Ollama.
            ...(request.jsonSchema && {
              responseMimeType: "application/json",
              responseJsonSchema: request.jsonSchema,
            }),
          },
        });
      } catch (error) {
        throw toGeminiError(error, model);
      }

      const text = response.text;
      if (!text) {
        const reason =
          response.promptFeedback?.blockReason ?? response.candidates?.[0]?.finishReason ?? "none";
        throw new LLMError(
          "invalid_output",
          `Gemini (${model}) returned no text. Reason: ${reason}.`,
          {
            provider: "gemini",
          },
        );
      }

      const usage = response.usageMetadata;
      return {
        text,
        provider: "gemini",
        model,
        usage: {
          inputTokens: usage?.promptTokenCount ?? 0,
          outputTokens: (usage?.candidatesTokenCount ?? 0) + (usage?.thoughtsTokenCount ?? 0),
        },
        latencyMs: Math.round(performance.now() - started),
      };
    },
  };
}

/** Gemini puts the suggested wait in the error body, e.g. "retryDelay": "37s". */
function retryAfterMs(message: string): number | undefined {
  const match = /"retryDelay"\s*:\s*"(\d+(?:\.\d+)?)s"/.exec(message);
  return match ? Math.ceil(Number(match[1]) * 1000) : undefined;
}

/** The SDK's message is often Gemini's raw JSON error body; keep just its human-readable text. */
function brief(message: string, max = 300): string {
  let text = message;
  try {
    const body = JSON.parse(message) as { error?: { message?: unknown } };
    if (typeof body.error?.message === "string") text = body.error.message;
  } catch {
    // Not JSON: use the message as it is.
  }
  const oneLine = text.replace(/\s+/g, " ").trim();
  return oneLine.length > max ? `${oneLine.slice(0, max - 1)}…` : oneLine;
}

/** Maps SDK errors (ApiError has an HTTP `status`) to LLMError kinds. Exported for tests. */
export function toGeminiError(error: unknown, model: string): LLMError {
  if (error instanceof LLMError) return error;

  const message = error instanceof Error ? error.message : String(error);
  const raw = (error as { status?: unknown } | null)?.status;
  const status = typeof raw === "number" ? raw : undefined;
  const base = { provider: "gemini" as const, status, cause: error };

  if (error instanceof Error && error.name === "AbortError") {
    return new LLMError("unknown", `Gemini request to ${model} was aborted or timed out.`, base);
  }

  switch (status) {
    case 400:
      return /api key/i.test(message)
        ? new LLMError("auth", `Gemini rejected the API key. Check GEMINI_API_KEY in .env.`, base)
        : new LLMError("bad_request", `Gemini rejected the request: ${brief(message)}`, base);
    case 401:
    case 403:
      return new LLMError(
        "auth",
        `Gemini refused access (${status}). Check GEMINI_API_KEY in .env: ${brief(message)}`,
        base,
      );
    case 404:
      return new LLMError(
        "model_not_found",
        `Gemini has no model "${model}" for this key. Run \`pnpm llm:models\` to list available models.`,
        base,
      );
    case 429:
      return /PerDay|per day|daily/i.test(message)
        ? new LLMError(
            "quota_exhausted",
            `Gemini's daily free-tier quota for ${model} is used up. It resets at midnight Pacific time; use another model or Ollama meanwhile.`,
            base,
          )
        : new LLMError("rate_limit", `Gemini rate limit hit for ${model}.`, {
            ...base,
            retryAfterMs: retryAfterMs(message),
          });
    case 500:
    case 502:
    case 503:
    case 504:
      return new LLMError(
        "unavailable",
        `Gemini is unavailable (${status}): ${brief(message)}`,
        base,
      );
    case undefined:
      // No HTTP status: the request never got an answer (DNS, offline, connection reset).
      return new LLMError("unavailable", `Could not reach Gemini: ${brief(message)}`, base);
    default:
      return new LLMError("unknown", `Gemini error (${status}): ${brief(message)}`, base);
  }
}
