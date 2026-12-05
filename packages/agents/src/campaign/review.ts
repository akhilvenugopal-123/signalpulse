/**
 * Human in the loop: the rep reviews every drafted email before anything is sent. The campaign
 * graph pauses at its approval node with a LangGraph interrupt (the run's state is saved by the
 * checkpointer), and the rep's decisions resume it. Then the approved emails are sent and the
 * rep's edits and rejections become feedback for the preference memory (memory/).
 *
 * This file holds the parts that don't need the graph: what the rep is asked, how approved
 * emails are sent, and what the review teaches.
 */
import type { ReviewFeedback, PreferenceStore } from "../memory/preferences";
import { fillMergeFields, firstName, type Mailer, type Recipient } from "../outreach/mailer";
import type { OutreachResult } from "../outreach/writer";
import type { ToolActivity } from "../research/mcp-tools";
import { observeCompliance, type ComplianceGate } from "./compliance";

export interface ReviewOptions {
  /** Who each company's email goes to (the CRM or an enrichment tool, in real life). */
  contactFor(domain: string): Recipient | undefined;
  /** The rep: the From address, and {{sender_name}}. */
  sender: Recipient;
  mailer: Mailer;
  /** Where learned preferences are kept. Without it, the review teaches nothing. */
  preferences?: PreferenceStore;
}

export interface DraftForApproval {
  domain: string;
  companyName: string;
  /** "flagged": it still failed review after the last rewrite, so it needs the rep's fixes. */
  status: "ready" | "flagged";
  subject: string;
  body: string;
  /** Null when there's no contact, so it can't be sent. */
  to: Recipient | null;
}

/** What the paused run asks the rep: the interrupt's value. */
export interface ApprovalRequest {
  drafts: DraftForApproval[];
}

/** Approve (optionally with the rep's edits) or reject (optionally saying why). */
export type ApprovalDecision =
  { action: "approve"; subject?: string; body?: string } | { action: "reject"; reason?: string };

/** The rep's answer, by domain. A draft without a decision isn't sent. */
export type ApprovalResponse = Record<string, ApprovalDecision>;

export type DeliveryOutcome =
  | {
      status: "sent";
      to: Recipient;
      /** The approved version, with merge fields as written. */
      subject: string;
      body: string;
      /** What went out, merge fields filled. */
      text: string;
      edited: boolean;
      messageId: string;
      sentAt: string;
    }
  | {
      status: "failed";
      to?: Recipient;
      subject: string;
      body: string;
      edited: boolean;
      error: string;
    }
  | { status: "rejected"; reason?: string }
  | { status: "skipped"; reason: string };

export function approvalRequest(
  emails: Record<string, OutreachResult>,
  contactFor: ReviewOptions["contactFor"],
): ApprovalRequest {
  return {
    drafts: Object.values(emails).map((email) => ({
      domain: email.domain,
      companyName: email.companyName,
      status: email.status,
      subject: email.email.subject,
      body: email.email.body,
      to: contactFor(email.domain) ?? null,
    })),
  };
}

/** Keeps only decisions about drafts that were asked about, with sane lengths. */
export function acceptedDecisions(response: unknown, request: ApprovalRequest): ApprovalResponse {
  const decisions: ApprovalResponse = {};
  if (!response || typeof response !== "object") return decisions;
  for (const draft of request.drafts) {
    const raw = (response as Record<string, unknown>)[draft.domain] as
      Record<string, unknown> | undefined;
    if (raw?.action === "reject") {
      const reason = typeof raw.reason === "string" ? raw.reason.trim().slice(0, 500) : "";
      decisions[draft.domain] = { action: "reject", ...(reason && { reason }) };
    } else if (raw?.action === "approve") {
      const text = (key: string, max: number) =>
        typeof raw[key] === "string" && (raw[key] as string).trim()
          ? (raw[key] as string).trim().slice(0, max)
          : undefined;
      const subject = text("subject", 200);
      const body = text("body", 4000);
      decisions[draft.domain] = {
        action: "approve",
        ...(subject && { subject }),
        ...(body && { body }),
      };
    }
  }
  return decisions;
}

/**
 * Sends the approved emails, one by one. Right before each send the compliance agent is asked
 * again (over A2A): the rep may approve days after the draft, and the company may have opted out
 * or become a customer since. If the agent can't be reached, the email isn't sent (fail closed).
 *
 * Each send's failure is caught and recorded rather than thrown: if this step threw, LangGraph
 * would run it again and send the earlier emails twice.
 */
export async function sendApproved(input: {
  emails: Record<string, OutreachResult>;
  decisions: ApprovalResponse;
  review: ReviewOptions;
  /** The compliance agent, asked again before each send. */
  compliance: ComplianceGate;
  /** The rep asked to skip companies already in the CRM. */
  skipExisting: boolean;
  /** Tagged on each message, so it can be traced back to the campaign. */
  threadId?: string;
  onActivity?: (domain: string, activity: ToolActivity) => void;
}): Promise<Record<string, DeliveryOutcome>> {
  const { review } = input;
  const delivery: Record<string, DeliveryOutcome> = {};
  for (const [domain, email] of Object.entries(input.emails)) {
    const decision = input.decisions[domain];
    if (!decision) {
      delivery[domain] = { status: "skipped", reason: "No decision from the rep" };
      continue;
    }
    if (decision.action === "reject") {
      delivery[domain] = {
        status: "rejected",
        ...(decision.reason && { reason: decision.reason }),
      };
      continue;
    }
    const subject = decision.subject ?? email.email.subject;
    const body = decision.body ?? email.email.body;
    const edited = subject !== email.email.subject || body !== email.email.body;
    const to = review.contactFor(domain);
    if (!to) {
      delivery[domain] = { status: "skipped", reason: "No contact for this company" };
      continue;
    }

    const gate = observeCompliance(
      input.compliance,
      (activity) => input.onActivity?.(domain, activity),
      `sender-${domain}`,
    );
    try {
      const [verdict] = await gate.screen([domain], { skipExisting: input.skipExisting });
      if (!verdict?.allowed) {
        delivery[domain] = {
          status: "skipped",
          reason: `Blocked by the compliance agent: ${verdict?.reason ?? "no verdict"}`,
        };
        continue;
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      delivery[domain] = {
        status: "skipped",
        reason: `Not sent: the compliance check failed (${message})`,
      };
      continue;
    }

    const callId = `send_email:${domain}`;
    input.onActivity?.(domain, {
      phase: "start",
      callId,
      name: "send_email",
      args: { to: to.email, subject },
    });
    const started = performance.now();
    const finished = (ok: boolean, summary: string) =>
      input.onActivity?.(domain, {
        phase: "end",
        callId,
        name: "send_email",
        ok,
        latencyMs: Math.round(performance.now() - started),
        summary,
      });
    try {
      const fields = { first_name: firstName(to.name), sender_name: review.sender.name };
      const text = fillMergeFields(body, fields);
      const { messageId } = await review.mailer.send({
        from: review.sender,
        to,
        subject: fillMergeFields(subject, fields),
        text,
        headers: {
          "X-SignalPulse-Lead": domain,
          ...(input.threadId && { "X-SignalPulse-Campaign": input.threadId }),
        },
      });
      finished(true, `Sent to ${to.email}`);
      delivery[domain] = {
        status: "sent",
        to,
        subject,
        body,
        text,
        edited,
        messageId,
        sentAt: new Date().toISOString(),
      };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      finished(false, message);
      delivery[domain] = { status: "failed", to, subject, body, edited, error: message };
    }
  }
  return delivery;
}

/** What the review teaches: every edit and every rejection. Unchanged approvals teach nothing. */
export function reviewFeedback(
  emails: Record<string, OutreachResult>,
  decisions: ApprovalResponse,
): ReviewFeedback[] {
  return Object.entries(decisions).flatMap(([domain, decision]): ReviewFeedback[] => {
    const email = emails[domain];
    if (!email) return [];
    const draft = { subject: email.email.subject, body: email.email.body };
    const base = { domain, companyName: email.companyName, draft };
    if (decision.action === "reject") {
      return [{ ...base, kind: "rejected", ...(decision.reason && { reason: decision.reason }) }];
    }
    const sent = { subject: decision.subject ?? draft.subject, body: decision.body ?? draft.body };
    return sent.subject === draft.subject && sent.body === draft.body
      ? []
      : [{ ...base, kind: "edited", sent }];
  });
}
