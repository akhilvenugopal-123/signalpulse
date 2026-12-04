import { Ollama, type Message } from "ollama";

import { normalizeVector, type EmbeddingProvider, type EmbeddingTask } from "../embeddings";
import { LLMError } from "../errors";
import {
  localToolCallId,
  type ChatMessage,
  type JsonSchema,
  type LLMProvider,
  type ModelRole,
} from "../types";

export interface OllamaSettings {
  /** Default http://127.0.0.1:11434. */
  host: string;
  models: Record<ModelRole, string>;
  /** Context window in tokens (Ollama's num_ctx). Agents that read web pages need more than the default. */
  contextLength?: number;
}

/** ChatMessage[] -> Ollama messages. Ollama matches tool results by tool name. Exported for tests. */
export function toOllamaMessages(messages: ChatMessage[]): Message[] {
  return messages.map((message): Message => {
    if (message.role === "user") return { role: "user", content: message.content };
    if (message.role === "tool") {
      return {
        role: "tool",
        tool_name: message.name,
        content: message.isError ? `Error: ${message.content}` : message.content,
      };
    }
    return {
      role: "assistant",
      content: message.content,
      ...(message.toolCalls?.length && {
        tool_calls: message.toolCalls.map((call) => ({
          function: { name: call.name, arguments: call.args },
        })),
      }),
    };
  });
}

/**
 * Ollama's constrained decoding enforces the schema's shape, but the model never sees the field
 * descriptions. Putting the schema in the prompt too is what Ollama's docs recommend.
 */
function schemaInstructions(jsonSchema: JsonSchema): string {
  return `Reply with a single JSON object that matches this JSON Schema. Follow each field's description.\n${JSON.stringify(jsonSchema, null, 2)}`;
}

/** A local model served by Ollama. Free, offline, and slower on a laptop CPU. */
export function createOllamaProvider(settings: OllamaSettings): LLMProvider {
  const client = new Ollama({ host: settings.host });

  return {
    id: "ollama",
    modelFor: (role) => settings.models[role],

    async complete(request) {
      const model = settings.models[request.role];
      const system = [request.system, request.jsonSchema && schemaInstructions(request.jsonSchema)]
        .filter(Boolean)
        .join("\n\n");
      const started = performance.now();

      let response;
      try {
        response = await client.chat({
          model,
          stream: false,
          // Thinking models (qwen3) would spend minutes reasoning on a CPU for an extraction task.
          think: false,
          messages: [
            ...(system ? [{ role: "system", content: system }] : []),
            ...toOllamaMessages(request.messages),
          ],
          format: request.jsonSchema,
          ...(request.tools?.length &&
            request.toolChoice !== "none" && {
              tools: request.tools.map((tool) => ({
                type: "function",
                function: {
                  name: tool.name,
                  description: tool.description,
                  parameters: tool.parameters,
                },
              })),
            }),
          options: {
            temperature: request.temperature,
            num_predict: request.maxOutputTokens,
            num_ctx: settings.contextLength,
          },
        });
      } catch (error) {
        throw toOllamaError(error, model, settings.host);
      }

      const toolCalls = (response.message.tool_calls ?? []).map((call) => ({
        id: localToolCallId(),
        name: call.function.name,
        args: call.function.arguments ?? {},
      }));

      if (!response.message.content.trim() && toolCalls.length === 0) {
        throw new LLMError("invalid_output", `Ollama (${model}) returned an empty reply.`, {
          provider: "ollama",
        });
      }

      return {
        text: response.message.content,
        toolCalls,
        provider: "ollama",
        model,
        usage: {
          inputTokens: response.prompt_eval_count ?? 0,
          outputTokens: response.eval_count ?? 0,
        },
        latencyMs: Math.round(performance.now() - started),
      };
    },
  };
}

export interface OllamaEmbeddingSettings {
  host: string;
  /** e.g. "nomic-embed-text" (download it first with `ollama pull nomic-embed-text`). */
  model: string;
  dimensions: number;
}

/**
 * nomic-embed-text was trained with a task prefix on every text and retrieves noticeably worse
 * without one. Other models get the text as it is.
 */
function withTaskPrefix(model: string, text: string, task: EmbeddingTask): string {
  if (!model.startsWith("nomic-embed")) return text;
  return `${task === "query" ? "search_query" : "search_document"}: ${text}`;
}

/** Local embeddings served by Ollama. */
export function createOllamaEmbedder(settings: OllamaEmbeddingSettings): EmbeddingProvider {
  const client = new Ollama({ host: settings.host });
  return {
    id: "ollama",
    model: settings.model,
    dimensions: settings.dimensions,
    async embed(texts, task) {
      if (texts.length === 0) return [];
      let response;
      try {
        response = await client.embed({
          model: settings.model,
          input: texts.map((text) => withTaskPrefix(settings.model, text, task)),
        });
      } catch (error) {
        throw toOllamaError(error, settings.model, settings.host);
      }
      const wrongSize = response.embeddings.find((v) => v.length !== settings.dimensions);
      if (response.embeddings.length !== texts.length || wrongSize) {
        throw new LLMError(
          "invalid_output",
          `Ollama (${settings.model}) returned ${wrongSize?.length ?? "?"}-long vectors; the index ` +
            `stores ${settings.dimensions}. Use a ${settings.dimensions}-dimension model such as nomic-embed-text.`,
          { provider: "ollama" },
        );
      }
      return response.embeddings.map(normalizeVector);
    },
  };
}

/** Maps ollama-js errors (ResponseError has `status_code`; fetch failures have none). */
export function toOllamaError(error: unknown, model: string, host: string): LLMError {
  if (error instanceof LLMError) return error;

  const message = error instanceof Error ? error.message : String(error);
  const raw = (error as { status_code?: unknown } | null)?.status_code;
  const status = typeof raw === "number" ? raw : undefined;
  const base = { provider: "ollama" as const, status, cause: error };

  if (status === 404 || /not found/i.test(message)) {
    return new LLMError(
      "model_not_found",
      `Ollama doesn't have "${model}". Download it with: ollama pull ${model}`,
      base,
    );
  }
  if (status === undefined) {
    return new LLMError(
      "unavailable",
      `Ollama isn't reachable at ${host}. Start the Ollama app (or run \`ollama serve\`). ${message}`,
      base,
    );
  }
  if (status === 400) {
    return new LLMError("bad_request", `Ollama rejected the request: ${message}`, base);
  }
  if (status >= 500) {
    return new LLMError("unavailable", `Ollama error (${status}): ${message}`, base);
  }
  return new LLMError("unknown", `Ollama error (${status}): ${message}`, base);
}
