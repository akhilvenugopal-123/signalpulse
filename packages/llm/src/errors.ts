import type { ProviderId } from "./types";

export type LLMErrorKind =
  /** Missing or rejected API key. */
  | "auth"
  /** Too many requests right now; worth retrying after a pause. */
  | "rate_limit"
  /** A daily (or longer) quota is used up; retrying today won't help. */
  | "quota_exhausted"
  /** Server error, overload, timeout or connection refused; worth retrying. */
  | "unavailable"
  /** The model name is wrong or the model isn't downloaded (Ollama). */
  | "model_not_found"
  /** The request itself was rejected, e.g. an unsupported schema keyword. */
  | "bad_request"
  /** The model replied, but not with usable output (empty, blocked, or not matching the schema). */
  | "invalid_output"
  | "unknown";

const RETRYABLE: ReadonlySet<LLMErrorKind> = new Set(["rate_limit", "unavailable"]);

/** Every adapter throws this, so callers handle Gemini and Ollama failures the same way. */
export class LLMError extends Error {
  readonly kind: LLMErrorKind;
  readonly provider: ProviderId | undefined;
  readonly status: number | undefined;
  /** How long the provider asked us to wait before retrying, when it said so. */
  readonly retryAfterMs: number | undefined;

  constructor(
    kind: LLMErrorKind,
    message: string,
    options: {
      provider?: ProviderId;
      status?: number;
      retryAfterMs?: number;
      cause?: unknown;
    } = {},
  ) {
    super(message, { cause: options.cause });
    this.name = "LLMError";
    this.kind = kind;
    this.provider = options.provider;
    this.status = options.status;
    this.retryAfterMs = options.retryAfterMs;
  }

  get retryable(): boolean {
    return RETRYABLE.has(this.kind);
  }
}

export function isLLMError(error: unknown): error is LLMError {
  return error instanceof LLMError;
}
