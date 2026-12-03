import { z } from "zod";

import { LLMError } from "./errors";
import {
  addUsage,
  type ChatMessage,
  type JsonSchema,
  type LLMProvider,
  type ModelRole,
  type ProviderId,
  type TokenUsage,
} from "./types";

export interface GenerateObjectOptions<T> {
  /** The shape the reply must have. Field `.describe()` texts reach the model as instructions. */
  schema: z.ZodType<T>;
  system?: string;
  prompt: string;
  /** Default "fast". */
  role?: ModelRole;
  /** Default 0: extraction should be repeatable. */
  temperature?: number;
  maxOutputTokens?: number;
  /** Model calls in total, counting repair attempts. Default 2. */
  maxAttempts?: number;
  signal?: AbortSignal;
}

export interface GenerateObjectResult<T> {
  object: T;
  provider: ProviderId;
  model: string;
  /** 1 when the first reply was valid; more when a repair was needed. */
  attempts: number;
  usage: TokenUsage;
  latencyMs: number;
}

/**
 * Rewrites the JSON Schema zod produces into the subset both providers accept:
 * - `type: ["string", "null"]` becomes `anyOf: [{ type: "string" }, { type: "null" }]`
 *   (Gemini documents anyOf, not type arrays);
 * - the ±2^53 bounds zod adds to every integer are dropped (noise in the prompt).
 */
function normalizeSchema(node: unknown): unknown {
  if (Array.isArray(node)) return node.map(normalizeSchema);
  if (node === null || typeof node !== "object") return node;

  const out: Record<string, unknown> = {};
  for (const [key, child] of Object.entries(node)) {
    if (key === "minimum" && child === Number.MIN_SAFE_INTEGER) continue;
    if (key === "maximum" && child === Number.MAX_SAFE_INTEGER) continue;
    out[key] = normalizeSchema(child);
  }

  if (Array.isArray(out.type)) {
    const { type, title, description, ...rest } = out;
    return {
      ...(title !== undefined && { title }),
      ...(description !== undefined && { description }),
      anyOf: (type as string[]).map((t) =>
        t === "null" ? { type: "null" } : { type: t, ...rest },
      ),
    };
  }
  return out;
}

/** zod -> JSON Schema that Gemini's responseJsonSchema and Ollama's `format` both accept. */
export function toJsonSchema(schema: z.ZodType): JsonSchema {
  return portableJsonSchema(z.toJSONSchema(schema) as JsonSchema);
}

/**
 * Any JSON Schema (e.g. an MCP tool's inputSchema) -> the subset Gemini and Ollama both accept,
 * for structured output or for tool parameters.
 */
export function portableJsonSchema(schema: JsonSchema): JsonSchema {
  const { $schema: _ignored, ...rest } = schema;
  return normalizeSchema(rest) as JsonSchema;
}

/** Some models wrap JSON in a ```json fence even in JSON mode. */
function stripFence(text: string): string {
  const match = /^\s*```(?:json)?\s*([\s\S]*?)\s*```\s*$/i.exec(text);
  return match ? match[1]! : text.trim();
}

type Parsed<T> = { ok: true; value: T } | { ok: false; problem: string };

function parseReply<T>(schema: z.ZodType<T>, text: string): Parsed<T> {
  let json: unknown;
  try {
    json = JSON.parse(stripFence(text));
  } catch (error) {
    return { ok: false, problem: `It was not valid JSON (${(error as Error).message}).` };
  }
  const result = schema.safeParse(json);
  if (result.success) return { ok: true, value: result.data };
  return { ok: false, problem: `It did not match the schema:\n${z.prettifyError(result.error)}` };
}

/**
 * Asks the model for JSON that matches `schema`, and checks the reply with zod.
 *
 * Providers constrain decoding to the schema, but that isn't a guarantee: limits like `max`
 * aren't always enforced and small models still slip. When the reply fails validation, the
 * model sees its own reply plus the exact problem and gets one more try (a small reflection
 * loop). Only then does it fail, with an `invalid_output` LLMError.
 */
export async function generateObject<T>(
  provider: LLMProvider,
  options: GenerateObjectOptions<T>,
): Promise<GenerateObjectResult<T>> {
  const maxAttempts = options.maxAttempts ?? 2;
  const jsonSchema = toJsonSchema(options.schema);
  const messages: ChatMessage[] = [{ role: "user", content: options.prompt }];
  let usage: TokenUsage = { inputTokens: 0, outputTokens: 0 };
  let latencyMs = 0;
  let problem = "";

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const reply = await provider.complete({
      role: options.role ?? "fast",
      system: options.system,
      messages,
      jsonSchema,
      temperature: options.temperature ?? 0,
      maxOutputTokens: options.maxOutputTokens,
      signal: options.signal,
    });
    usage = addUsage(usage, reply.usage);
    latencyMs += reply.latencyMs;

    const parsed = parseReply(options.schema, reply.text);
    if (parsed.ok) {
      return {
        object: parsed.value,
        provider: reply.provider,
        model: reply.model,
        attempts: attempt,
        usage,
        latencyMs,
      };
    }

    problem = parsed.problem;
    messages.push(
      { role: "assistant", content: reply.text },
      {
        role: "user",
        content: `Your previous reply can't be used. ${problem}\nReply again with only the corrected JSON object.`,
      },
    );
  }

  throw new LLMError(
    "invalid_output",
    `${provider.id} (${provider.modelFor(options.role ?? "fast")}) gave no valid JSON after ${maxAttempts} attempts. Last problem: ${problem}`,
    { provider: provider.id },
  );
}
