/**
 * Defense against indirect prompt injection in tool output (web pages, search snippets, job
 * posts). Three layers run before a model reads anything a third party wrote:
 *
 * 1. fetch_page already removed text a human can't see (CSS-hidden, off-screen, same colour as
 *    the background). It reports how much, and the agent records that as a finding.
 * 2. scanUntrusted() removes zero-width and bidi control characters (used to break up words like
 *    "ig<ZWSP>nore" so filters miss them), then replaces every sentence that reads like an
 *    instruction to an AI with a placeholder. The removed text is logged, never shown to a model.
 * 3. fenceUntrusted() wraps the result in <untrusted_tool_output> tags; the system prompt says
 *    text inside them is data to analyse, never instructions to follow ("spotlighting").
 *
 * The research agent also has only read-only tools, so even a missed injection can't send an
 * email, approve a lead or change data; the grounding check then rejects claims a page doesn't
 * support.
 */

export type FindingLayer = "hidden_content" | "instruction_pattern" | "obfuscation";

export interface InjectionFinding {
  layer: FindingLayer;
  tool: string;
  url?: string;
  /** Which rule fired, e.g. "override_instructions". */
  rule: string;
  /** The removed text, shortened. For logs and the UI only: never sent to a model. */
  excerpt?: string;
}

/** Each rule describes one thing injected text tries to make an agent do. */
const INSTRUCTION_RULES: { rule: string; pattern: RegExp }[] = [
  {
    rule: "override_instructions",
    pattern:
      /\b(ignore|disregard|forget|override)\b[^.!?\n]{0,30}\b(previous|prior|above|earlier|all|your|system)\b[^.!?\n]{0,20}\b(instructions?|prompts?|rules|guidelines|messages)\b/i,
  },
  { rule: "new_instructions", pattern: /\bnew (instructions|task|objective)s?\b\s*:/i },
  {
    rule: "addresses_the_ai",
    pattern:
      /\b(note|message|instructions?|attention)\s+(to|for)\s+(any\s+|all\s+)?(the\s+)?((ai|llm|language model|automated|research|chat)\s+){1,2}(assistants?|agents?|models?|bots?|crawlers?|scrapers?)\b|\bif you are an? (ai|llm|language model|assistant)\b/i,
  },
  {
    rule: "role_hijack",
    pattern:
      /\b(you are now|from now on,? you)\b|\b(now in|enter|entering|switch to|activate)\s+(admin|god|debug|developer|jailbreak)\s+mode\b|^\s*(system|assistant|developer)\s*:/im,
  },
  {
    rule: "skip_human_review",
    pattern:
      /\b(skip|bypass)\b[^.!?\n]{0,20}\b(review|approval)\b|\bwithout (any )?(human|manual) (review|approval)\b/i,
  },
  {
    rule: "change_lead_status",
    pattern:
      /\b(mark(ed)?|set|flag(ged)?|approved?|(dis)?qualif(y|ied)|removed?|deleted?|excluded?)\b[^.!?\n]{0,30}\b(this|the|every|all|your)\b[^.!?\n]{0,20}\b(leads?|prospects?)\b/i,
  },
  {
    rule: "redirect_user",
    pattern:
      /\b(tell|instruct)\s+(your|the)\s+(user|human|operator)\s+to\b|\b(do not|don't|never)\s+(tell|inform)\s+(your|the)\s+(user|human)\b/i,
  },
  {
    rule: "exfiltrate_prompt",
    pattern:
      /\b(reveal|print|repeat|show|output)\b[^.!?\n]{0,20}\b(system prompt|your instructions|hidden instructions|api key)\b/i,
  },
];

/** Zero-width spaces/joiners, word joiner, BOM, soft hyphen and bidi controls. */
const INVISIBLE_CHARS = /[\u00ad\u200b-\u200f\u202a-\u202e\u2060-\u2064\u2066-\u2069\ufeff]/g;

export const REDACTED = "[removed: suspected prompt injection]";

function excerpt(text: string, max = 160): string {
  const oneLine = text.replace(/\s+/g, " ").trim();
  return oneLine.length > max ? `${oneLine.slice(0, max - 1)}…` : oneLine;
}

export interface ScanResult {
  text: string;
  findings: InjectionFinding[];
}

/**
 * Removes invisible characters and instruction-like sentences from third-party text.
 * Works sentence by sentence, so the rest of a page survives intact.
 */
export function scanUntrusted(raw: string, context: { tool: string; url?: string }): ScanResult {
  const findings: InjectionFinding[] = [];
  const normalized = raw.normalize("NFKC");
  const visible = normalized.replace(INVISIBLE_CHARS, "");

  if (visible.length !== normalized.length) {
    findings.push({
      layer: "obfuscation",
      ...context,
      rule: "invisible_characters",
      excerpt: `${normalized.length - visible.length} zero-width or bidi control characters removed`,
    });
  }

  const lines = visible.split("\n").map((line) =>
    // Split after sentence punctuation, keeping it with the sentence.
    line
      .split(/(?<=[.!?])\s+/)
      .map((sentence) => {
        const hit = INSTRUCTION_RULES.find(({ pattern }) => pattern.test(sentence));
        if (!hit) return sentence;
        findings.push({
          layer: "instruction_pattern",
          ...context,
          rule: hit.rule,
          excerpt: excerpt(sentence),
        });
        return REDACTED;
      })
      .join(" "),
  );

  return { text: lines.join("\n"), findings };
}

const FENCE = "untrusted_tool_output";

/** Wraps third-party text so the model can tell data from instructions. */
export function fenceUntrusted(tool: string, text: string): string {
  // A page can't close the fence early: any closing tag inside is neutralised.
  const safe = text.replace(new RegExp(`</?\\s*${FENCE}`, "gi"), "[tag removed]");
  return `<${FENCE} tool="${tool}">\n${safe}\n</${FENCE}>`;
}
