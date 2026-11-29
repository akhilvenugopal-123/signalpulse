/**
 * Provider-agnostic LLM layer.
 *
 * The rest of the app codes against these types only. Concrete adapters
 * (Gemini free tier for hosting, Ollama for local/offline) arrive in step 4.
 */

export const PROVIDER_IDS = ["gemini", "ollama"] as const;
export type ProviderId = (typeof PROVIDER_IDS)[number];

/** "fast" = router, classifier, judge, workers. "strong" = supervisor, copywriter. */
export type ModelRole = "fast" | "strong";

export interface LLMConfig {
  provider: ProviderId;
  models: Record<ModelRole, string>;
}

export function isProviderId(value: string): value is ProviderId {
  return (PROVIDER_IDS as readonly string[]).includes(value);
}
