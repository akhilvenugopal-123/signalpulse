/**
 * The research agent: a ReAct loop (reason -> act with a tool -> observe -> repeat) built as a
 * LangGraph state graph.
 *
 *   START -> model -> tools -> model -> ... -> verify -> END
 *              \-> nudge (replied in text instead of calling a tool) -> model
 *
 * - model:  the LLM sees the conversation and the MCP tools (plus submit_report) and picks calls.
 * - tools:  runs the calls in parallel over MCP, sanitizes each result (sanitize.ts), records
 *           pages and tech detections for the grounding check, and fences the text as untrusted.
 * - verify: the grounding check (grounding.ts) keeps only claims the cited page supports.
 *
 * Every model call, tool call and safety check is a Langfuse observation (see tracing.ts).
 */
import { Annotation, END, START, StateGraph } from "@langchain/langgraph";
import {
  getActiveTraceId,
  propagateAttributes,
  startActiveObservation,
  startObservation,
} from "@langfuse/tracing";
import {
  addUsage,
  toJsonSchema,
  type ChatMessage,
  type LLMProvider,
  type ModelRole,
  type TokenUsage,
  type ToolCall,
  type ToolDefinition,
  type ToolMessage,
} from "@signalpulse/llm";
import { toSandboxPath } from "@signalpulse/mcp-research";
import { z } from "zod";

import type { SellerProfile } from "../seller";
import {
  checkGrounding,
  checkQualification,
  type CheckedSignal,
  type PageRecord,
  type QualificationCheck,
  type TechRecord,
} from "./grounding";
import type { ResearchTools } from "./mcp-tools";
import { NUDGE, researchSystemPrompt, SUBMIT_REPORT_TOOL } from "./prompt";
import { reportSchemaFor, type ResearchReport } from "./report";
import { fenceUntrusted, scanUntrusted, type InjectionFinding } from "./sanitize";

export interface ResearchOptions {
  provider: LLMProvider;
  tools: ResearchTools;
  /** The company's domain, e.g. "supportbay.example". */
  domain: string;
  /** Who is selling: steers the research and defines the qualification questions. */
  seller: SellerProfile;
  /** Default "fast": research is a worker task, and Flash-Lite has the most free quota. */
  role?: ModelRole;
  /** Model turns before the agent must hand in its report. Default 14. */
  maxTurns?: number;
  /** Longest page text the agent may ask fetch_page for. Default 8000 characters. */
  maxPageChars?: number;
  /**
   * When the conversation grows past this many characters, the oldest tool results are
   * replaced by a short note (small local models have small context windows). Default: no limit.
   */
  contextBudgetChars?: number;
  /** Maps a URL to the form the tools return. Default: sandbox paths. */
  canonicalUrl?: (url: string) => string;
  /** Pages the rep asked the agent to read as well, e.g. a blog post they spotted. */
  alsoRead?: string[];
}

export function researchRequest(domain: string, alsoRead: string[] = []): string {
  return alsoRead.length === 0
    ? `Research ${domain}.`
    : `Research ${domain}. Also read these pages: ${alsoRead.join(", ")}.`;
}

export interface ToolLogEntry {
  name: string;
  args: Record<string, unknown>;
  ok: boolean;
  latencyMs: number;
}

export interface ResearchResult {
  domain: string;
  /** "no_report" when the agent ran out of turns without a valid report. */
  status: "completed" | "no_report";
  /** The report with only verified signals. */
  report?: ResearchReport;
  /** Every reported signal with its grounding verdict. */
  checkedSignals: CheckedSignal[];
  /** Each qualification question with the claimed and the verified answer. */
  qualification: QualificationCheck[];
  pagesRead: PageRecord[];
  techDetections: TechRecord[];
  findings: InjectionFinding[];
  toolCalls: ToolLogEntry[];
  modelTurns: number;
  provider: string;
  model: string;
  usage: TokenUsage;
  latencyMs: number;
  /** Langfuse trace id when tracing is on. */
  traceId?: string;
}

const ResearchState = Annotation.Root({
  messages: Annotation<ChatMessage[]>({ reducer: (a, b) => a.concat(b), default: () => [] }),
  pages: Annotation<Record<string, PageRecord>>({
    reducer: (a, b) => ({ ...a, ...b }),
    default: () => ({}),
  }),
  tech: Annotation<Record<string, TechRecord>>({
    reducer: (a, b) => ({ ...a, ...b }),
    default: () => ({}),
  }),
  findings: Annotation<InjectionFinding[]>({ reducer: (a, b) => a.concat(b), default: () => [] }),
  toolLog: Annotation<ToolLogEntry[]>({ reducer: (a, b) => a.concat(b), default: () => [] }),
  modelTurns: Annotation<number>({ reducer: (a, b) => a + b, default: () => 0 }),
  usage: Annotation<TokenUsage>({
    reducer: addUsage,
    default: () => ({ inputTokens: 0, outputTokens: 0 }),
  }),
  report: Annotation<ResearchReport | undefined>({
    reducer: (_, next) => next,
    default: () => undefined,
  }),
  checked: Annotation<CheckedSignal[]>({ reducer: (_, next) => next, default: () => [] }),
  qualification: Annotation<QualificationCheck[]>({
    reducer: (_, next) => next,
    default: () => [],
  }),
});
type State = typeof ResearchState.State;
type Update = typeof ResearchState.Update;

/** What one tool call adds to the state; the tools node merges them into one update. */
interface ToolUpdate {
  messages: ToolMessage[];
  findings?: InjectionFinding[];
  toolLog?: ToolLogEntry[];
  pages?: Record<string, PageRecord>;
  tech?: Record<string, TechRecord>;
  report?: ResearchReport;
}

export function defaultCanonicalUrl(url: string): string {
  return toSandboxPath(url) ?? url.trim().replace(/\/+$/, "");
}

function submitReportTool(schema: z.ZodType): ToolDefinition {
  return {
    name: SUBMIT_REPORT_TOOL,
    description:
      "Hand in the finished research report. Call it once, when you're done researching. " +
      "Every signal must quote its source page word for word.",
    parameters: toJsonSchema(schema),
  };
}

function toolMessage(call: ToolCall, content: string, isError = false): ToolMessage {
  return { role: "tool", toolCallId: call.id, name: call.name, content, isError };
}

/** Replaces the oldest tool results with a note until the conversation fits the budget. */
export function compactHistory(messages: ChatMessage[], budgetChars: number): ChatMessage[] {
  const size = (list: ChatMessage[]) =>
    list.reduce((total, m) => total + m.content.length + (m.role === "assistant" ? 200 : 0), 0);
  if (size(messages) <= budgetChars) return messages;
  const compacted = [...messages];
  // Keep the most recent results intact: those are the ones the model is working with.
  const toolIndexes = compacted.flatMap((m, i) => (m.role === "tool" ? [i] : [])).slice(0, -3);
  for (const index of toolIndexes) {
    if (size(compacted) <= budgetChars) break;
    const message = compacted[index] as ToolMessage;
    compacted[index] = {
      ...message,
      content: `(Earlier ${message.name} result removed to save space. Fetch it again if you need to quote it.)`,
    };
  }
  return compacted;
}

function previewMessages(messages: ChatMessage[]): unknown {
  // Enough to read the trace without storing every page in full on every generation.
  return messages.slice(-6).map((m) => ({
    role: m.role,
    ...(m.role === "tool" && { tool: m.name }),
    content: m.content.length > 1500 ? `${m.content.slice(0, 1500)}…` : m.content,
    ...(m.role === "assistant" && m.toolCalls?.length && { toolCalls: m.toolCalls }),
  }));
}

export function createResearchGraph(options: ResearchOptions) {
  const role = options.role ?? "fast";
  const maxTurns = options.maxTurns ?? 14;
  const maxPageChars = options.maxPageChars ?? 8000;
  const canonicalUrl = options.canonicalUrl ?? defaultCanonicalUrl;
  const reportSchema = reportSchemaFor(options.seller);
  const submitTool = submitReportTool(reportSchema);
  const system = researchSystemPrompt(options.seller, options.domain, Math.max(4, maxTurns - 2));
  const known = new Set(options.tools.definitions.map((tool) => tool.name));

  async function model(state: State): Promise<Update> {
    const lastTurn = state.modelTurns + 1 >= maxTurns;
    const messages =
      options.contextBudgetChars === undefined
        ? state.messages
        : compactHistory(state.messages, options.contextBudgetChars);
    const generation = startObservation(
      `model turn ${state.modelTurns + 1}`,
      {
        model: options.provider.modelFor(role),
        input: previewMessages(messages),
        modelParameters: { temperature: 0, toolChoice: lastTurn ? "required" : "auto" },
      },
      { asType: "generation" },
    );
    try {
      const reply = await options.provider.complete({
        role,
        system,
        messages,
        // On the last turn only submit_report is offered, and calling it is required.
        tools: lastTurn ? [submitTool] : [...options.tools.definitions, submitTool],
        toolChoice: lastTurn ? "required" : "auto",
        temperature: 0,
      });
      generation
        .update({
          output: { text: reply.text, toolCalls: reply.toolCalls },
          usageDetails: { input: reply.usage.inputTokens, output: reply.usage.outputTokens },
        })
        .end();
      return {
        messages: [
          {
            role: "assistant",
            content: reply.text,
            toolCalls: reply.toolCalls,
            providerData: reply.providerData,
          },
        ],
        modelTurns: 1,
        usage: reply.usage,
      };
    } catch (error) {
      generation
        .update({
          level: "ERROR",
          statusMessage: error instanceof Error ? error.message : String(error),
        })
        .end();
      throw error;
    }
  }

  function nudge(): Update {
    return { messages: [{ role: "user", content: NUDGE }] };
  }

  async function runTool(call: ToolCall): Promise<ToolUpdate> {
    if (call.name === SUBMIT_REPORT_TOOL) {
      const parsed = reportSchema.safeParse(call.args);
      if (!parsed.success) {
        return {
          messages: [
            toolMessage(
              call,
              `The report isn't valid:\n${z.prettifyError(parsed.error)}\nFix it and call ${SUBMIT_REPORT_TOOL} again.`,
              true,
            ),
          ],
        };
      }
      return { report: parsed.data, messages: [toolMessage(call, "Report received.")] };
    }
    if (!known.has(call.name)) {
      return { messages: [toolMessage(call, `There is no tool called "${call.name}".`, true)] };
    }

    const args = { ...call.args };
    if (call.name === "fetch_page") {
      args.maxChars = Math.min(Number(args.maxChars) || maxPageChars, maxPageChars);
    }
    const span = startObservation(`tool ${call.name}`, { input: args }, { asType: "tool" });
    const started = performance.now();
    let outcome;
    try {
      outcome = await options.tools.call(call.name, args);
    } catch (error) {
      outcome = { text: `The tool failed: ${(error as Error).message}`, isError: true };
    }
    const latencyMs = Math.round(performance.now() - started);
    const structured = "structured" in outcome ? outcome.structured : undefined;
    const url = typeof structured?.url === "string" ? structured.url : undefined;

    const scan = scanUntrusted(outcome.text, { tool: call.name, url });
    const findings = [...scan.findings];
    const hidden = structured?.hiddenContent as { passages: number; reasons: string[] } | undefined;
    if (hidden) {
      findings.unshift({
        layer: "hidden_content",
        tool: call.name,
        url,
        rule: hidden.reasons.join(", "),
        excerpt: `fetch_page removed ${hidden.passages} hidden passage(s) before the model saw the page`,
      });
    }
    if (findings.length > 0) {
      startObservation(
        "prompt injection guard",
        { input: { tool: call.name, url }, output: findings, level: "WARNING" },
        { asType: "guardrail" },
      ).end();
    }

    const update: ToolUpdate = {
      messages: [toolMessage(call, fenceUntrusted(call.name, scan.text), outcome.isError)],
      findings,
      toolLog: [{ name: call.name, args, ok: !outcome.isError, latencyMs }],
    };
    if (!outcome.isError && structured && url) {
      const key = canonicalUrl(url);
      if (call.name === "fetch_page") {
        update.pages = {
          [key]: {
            url: key,
            title: structured.title as string | undefined,
            publishedOn: structured.publishedOn as string | undefined,
            // The grounding check compares against exactly what the model was shown.
            text: scanUntrusted(String(structured.text ?? ""), { tool: call.name }).text,
          },
        };
      } else if (call.name === "detect_tech_stack") {
        update.tech = {
          [key]: { url: key, technologies: structured.technologies as TechRecord["technologies"] },
        };
      }
    }
    span
      .update({
        output: scan.text.length > 3000 ? `${scan.text.slice(0, 3000)}…` : scan.text,
        metadata: { latencyMs, injectionFindings: findings.length },
        ...(outcome.isError && { level: "WARNING" as const }),
      })
      .end();
    return update;
  }

  async function tools(state: State): Promise<Update> {
    const last = state.messages.at(-1);
    const calls = last?.role === "assistant" ? (last.toolCalls ?? []) : [];
    const updates = await Promise.all(calls.map(runTool));
    // One combined update keeps the tool results in the same order as the calls.
    return {
      messages: updates.flatMap((u) => u.messages),
      findings: updates.flatMap((u) => u.findings ?? []),
      toolLog: updates.flatMap((u) => u.toolLog ?? []),
      pages: Object.assign({}, ...updates.map((u) => u.pages ?? {})),
      tech: Object.assign({}, ...updates.map((u) => u.tech ?? {})),
      report: updates.find((u) => u.report)?.report ?? state.report,
    };
  }

  function verify(state: State): Update {
    if (!state.report) return { checked: [], qualification: [] };
    const checked = checkGrounding({
      signals: state.report.signals,
      pages: state.pages,
      tech: state.tech,
      canonicalUrl,
    });
    const rejected = checked.filter((c) => c.verdict.status === "rejected");
    startObservation(
      "grounding check",
      {
        input: { signals: checked.length },
        output: {
          verified: checked.length - rejected.length,
          rejected: rejected.map((c) => ({ summary: c.signal.summary, verdict: c.verdict })),
        },
        level: rejected.length > 0 ? "WARNING" : "DEFAULT",
      },
      { asType: "evaluator" },
    ).end();
    const qualification = checkQualification({
      seller: options.seller,
      answers: state.report.qualification,
      pages: state.pages,
      canonicalUrl,
    });
    return { checked, qualification };
  }

  const afterModel = (state: State) => {
    const last = state.messages.at(-1);
    if (last?.role === "assistant" && (last.toolCalls?.length ?? 0) > 0) return "tools";
    return state.modelTurns >= maxTurns ? "verify" : "nudge";
  };
  const afterTools = (state: State) =>
    state.report || state.modelTurns >= maxTurns ? "verify" : "model";

  return (
    new StateGraph(ResearchState)
      .addNode("model", model)
      .addNode("tools", tools)
      .addNode("nudge", nudge)
      .addNode("verify", verify)
      .addEdge(START, "model")
      .addConditionalEdges("model", afterModel, ["tools", "nudge", "verify"])
      .addEdge("nudge", "model")
      .addConditionalEdges("tools", afterTools, ["model", "verify"])
      .addEdge("verify", END)
      // Inside a campaign, the campaign's checkpoints cover this run: saving every model turn as
      // well would write hundreds of rows per company for nothing.
      .compile({ name: "research-agent", checkpointer: false })
  );
}

const NO_TRACE = /^0+$/;

/** Researches one company end to end and returns the verified report. */
export async function researchCompany(options: ResearchOptions): Promise<ResearchResult> {
  const graph = createResearchGraph(options);
  const role = options.role ?? "fast";
  const started = performance.now();

  // Inside a campaign the research is one branch of the campaign's trace, so keep its name.
  const traced = <T>(run: () => T): T =>
    getActiveTraceId()
      ? run()
      : propagateAttributes(
          {
            traceName: "research-company",
            tags: ["research", options.provider.id],
            metadata: { domain: options.domain },
          },
          run,
        );

  return traced(() =>
    startActiveObservation(
      "research-company",
      async (agent) => {
        agent.update({ input: { domain: options.domain, seller: options.seller.name } });
        const state = await graph.invoke(
          {
            messages: [
              { role: "user", content: researchRequest(options.domain, options.alsoRead) },
            ],
          },
          // Each model turn and tool round is one LangGraph step, plus nudges and verify.
          { recursionLimit: (options.maxTurns ?? 14) * 3 + 5 },
        );

        const verified = state.checked.filter((c) => c.verdict.status === "verified");
        const result: ResearchResult = {
          domain: options.domain,
          status: state.report ? "completed" : "no_report",
          ...(state.report && {
            report: {
              ...state.report,
              signals: verified.map((c) => c.signal),
              // Only verified answers stand; the rest became "unknown".
              qualification: Object.fromEntries(
                state.qualification.map((q) => [
                  q.id,
                  { answer: q.answer, evidence: q.evidence, sourceUrl: q.sourceUrl },
                ]),
              ),
            },
          }),
          checkedSignals: state.checked,
          qualification: state.qualification,
          pagesRead: Object.values(state.pages),
          techDetections: Object.values(state.tech),
          findings: state.findings,
          toolCalls: state.toolLog,
          modelTurns: state.modelTurns,
          provider: options.provider.id,
          model: options.provider.modelFor(role),
          usage: state.usage,
          latencyMs: Math.round(performance.now() - started),
          ...(!NO_TRACE.test(agent.traceId) && { traceId: agent.traceId }),
        };
        agent.update({
          output: {
            status: result.status,
            verifiedSignals: verified.length,
            rejectedSignals: state.checked.length - verified.length,
            injectionFindings: state.findings.length,
            qualification: Object.fromEntries(state.qualification.map((q) => [q.id, q.answer])),
          },
        });
        return result;
      },
      { asType: "agent" },
    ),
  );
}
