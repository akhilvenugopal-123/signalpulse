import { FunctionCallingConfigMode, GoogleGenAI, type Content, type Part } from "@google/genai";

import { batches, normalizeVector, type EmbeddingProvider } from "../embeddings";
import { LLMError } from "../errors";
import {
  isLocalToolCallId,
  localToolCallId,
  type ChatMessage,
  type LLMProvider,
  type ModelRole,
  type ToolCall,
  type ToolChoice,
} from "../types";

/** Gemini's own call ids go back to Gemini; ids we made up stay on our side. */
function geminiId(id: string): string | undefined {
  return isLocalToolCallId(id) ? undefined : id;
}

const TOOL_MODES: Record<ToolChoice, FunctionCallingConfigMode> = {
  auto: FunctionCallingConfigMode.AUTO,
  required: FunctionCallingConfigMode.ANY,
  none: FunctionCallingConfigMode.NONE,
};

/**
 * ChatMessage[] -> Gemini contents. A model turn that has providerData is replayed exactly as
 * Gemini sent it (thought signatures included); consecutive tool results become one user turn
 * with a functionResponse part each, which is how Gemini expects answers to parallel calls.
 * Exported for tests.
 */
export function toGeminiContents(messages: ChatMessage[]): Content[] {
  const contents: Content[] = [];
  for (const message of messages) {
    if (message.role === "user") {
      contents.push({ role: "user", parts: [{ text: message.content }] });
    } else if (message.role === "assistant") {
      if (message.providerData) {
        contents.push(message.providerData as Content);
        continue;
      }
      const parts: Part[] = [];
      if (message.content) parts.push({ text: message.content });
      for (const call of message.toolCalls ?? []) {
        parts.push({ functionCall: { id: geminiId(call.id), name: call.name, args: call.args } });
      }
      contents.push({ role: "model", parts });
    } else {
      const part: Part = {
        functionResponse: {
          id: geminiId(message.toolCallId),
          name: message.name,
          response: message.isError ? { error: message.content } : { output: message.content },
        },
      };
      const previous = contents.at(-1);
      if (previous?.role === "user" && previous.parts?.every((p) => p.functionResponse)) {
        previous.parts.push(part);
      } else {
        contents.push({ role: "user", parts: [part] });
      }
    }
  }
  return contents;
}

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
          contents: toGeminiContents(request.messages),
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
            // parametersJsonSchema is the standard-JSON-Schema twin of responseJsonSchema.
            ...(request.tools?.length && {
              tools: [
                {
                  functionDeclarations: request.tools.map((tool) => ({
                    name: tool.name,
                    description: tool.description,
                    parametersJsonSchema: tool.parameters,
                  })),
                },
              ],
              toolConfig: {
                functionCallingConfig: { mode: TOOL_MODES[request.toolChoice ?? "auto"] },
              },
            }),
          },
        });
      } catch (error) {
        throw toGeminiError(error, model);
      }

      const content = response.candidates?.[0]?.content;
      const parts = content?.parts ?? [];
      // Read the parts directly: the SDK's `text` getter warns when a reply also has calls.
      const text = parts
        .filter((part) => typeof part.text === "string" && !part.thought)
        .map((part) => part.text)
        .join("");
      const toolCalls: ToolCall[] = parts.flatMap((part) =>
        part.functionCall?.name
          ? [
              {
                id: part.functionCall.id ?? localToolCallId(),
                name: part.functionCall.name,
                args: part.functionCall.args ?? {},
              },
            ]
          : [],
      );

      if (!text && toolCalls.length === 0) {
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
        toolCalls,
        providerData: toolCalls.length > 0 ? content : undefined,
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

export interface GeminiEmbeddingSettings {
  apiKey: string;
  /** e.g. "gemini-embedding-001". */
  model: string;
  dimensions: number;
  /** Per-request timeout. Default 60 s. */
  timeoutMs?: number;
}

/** Gemini's limit on texts per embedContent request. */
const GEMINI_EMBED_BATCH = 100;

/**
 * Gemini embeddings. Several texts go in one request, and Gemini returns one vector per text.
 * (gemini-embedding-2 instead folds a list into a single vector, so it would need one request
 * per text; gemini-embedding-001 is the default for that reason.) Vectors shortened below the
 * model's full size aren't unit length, so they're normalized here.
 */
export function createGeminiEmbedder(settings: GeminiEmbeddingSettings): EmbeddingProvider {
  const client = new GoogleGenAI({
    apiKey: settings.apiKey,
    httpOptions: { timeout: settings.timeoutMs ?? 60_000, retryOptions: { attempts: 1 } },
  });

  return {
    id: "gemini",
    model: settings.model,
    dimensions: settings.dimensions,
    async embed(texts, task) {
      const vectors: number[][] = [];
      for (const batch of batches(texts, GEMINI_EMBED_BATCH)) {
        let response;
        try {
          response = await client.models.embedContent({
            model: settings.model,
            contents: batch,
            config: {
              outputDimensionality: settings.dimensions,
              taskType: task === "query" ? "RETRIEVAL_QUERY" : "RETRIEVAL_DOCUMENT",
            },
          });
        } catch (error) {
          throw toGeminiError(error, settings.model);
        }
        const got = response.embeddings ?? [];
        if (
          got.length !== batch.length ||
          got.some((e) => e.values?.length !== settings.dimensions)
        ) {
          throw new LLMError(
            "invalid_output",
            `Gemini (${settings.model}) returned ${got.length} embeddings for ${batch.length} texts, ` +
              `or vectors that aren't ${settings.dimensions} long.`,
            { provider: "gemini" },
          );
        }
        vectors.push(...got.map((e) => normalizeVector(e.values!)));
      }
      return vectors;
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
