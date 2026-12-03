/**
 * Langfuse tracing over OpenTelemetry. The agents create observations with @langfuse/tracing
 * (an agent span per run, a generation per model call, a tool span per tool call, guardrail and
 * evaluator spans for the safety checks). Those calls are no-ops until initTracing() registers
 * a tracer provider, which it only does when Langfuse keys are set, so tracing is opt-in:
 *
 *   LANGFUSE_PUBLIC_KEY=pk-lf-...
 *   LANGFUSE_SECRET_KEY=sk-lf-...
 *   LANGFUSE_BASE_URL=https://cloud.langfuse.com   (EU region; https://us.cloud.langfuse.com for US)
 */
import { LangfuseClient } from "@langfuse/client";
import { LangfuseSpanProcessor } from "@langfuse/otel";
import { NodeTracerProvider } from "@opentelemetry/sdk-trace-node";

export interface Tracing {
  enabled: boolean;
  /** Link to a trace in the Langfuse UI, or undefined when tracing is off. */
  traceUrl(traceId: string): Promise<string | undefined>;
  /** Sends buffered spans. Call before a script exits. */
  shutdown(): Promise<void>;
}

const disabled: Tracing = {
  enabled: false,
  traceUrl: async () => undefined,
  shutdown: async () => {},
};

type Env = Record<string, string | undefined>;

export function langfuseConfigured(env: Env = process.env): boolean {
  return Boolean(env.LANGFUSE_PUBLIC_KEY?.trim() && env.LANGFUSE_SECRET_KEY?.trim());
}

export function initTracing(env: Env = process.env): Tracing {
  if (!langfuseConfigured(env)) return disabled;

  const credentials = {
    publicKey: env.LANGFUSE_PUBLIC_KEY!.trim(),
    secretKey: env.LANGFUSE_SECRET_KEY!.trim(),
    baseUrl: env.LANGFUSE_BASE_URL?.trim() || "https://cloud.langfuse.com",
  };
  const provider = new NodeTracerProvider({
    spanProcessors: [new LangfuseSpanProcessor({ ...credentials, environment: "development" })],
  });
  // Registers the provider and an AsyncLocalStorage context manager, so spans started inside
  // LangGraph nodes nest under the run's agent span.
  provider.register();
  const client = new LangfuseClient(credentials);

  return {
    enabled: true,
    async traceUrl(traceId) {
      try {
        return await client.getTraceUrl(traceId);
      } catch {
        return `${credentials.baseUrl}/trace/${traceId}`;
      }
    },
    async shutdown() {
      await provider.forceFlush();
      await provider.shutdown();
    },
  };
}
