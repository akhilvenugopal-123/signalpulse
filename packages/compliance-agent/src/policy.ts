/**
 * The compliance policy: may Acme Trust's sales agents contact this company? It's rules, not a
 * model, on purpose. "Is this domain on the do-not-contact list?" has one right answer, and the
 * agent that owns the CRM and the suppression list should give it the same way every time.
 */
import { crmAccounts, doNotContactDomains } from "@signalpulse/sandbox";

export interface CrmRecord {
  domain: string;
  companyName?: string;
  status: "in_pipeline" | "customer" | "closed_lost" | "do_not_contact";
  stage?: string;
}

/** Where the agent reads the seller's CRM and suppression list. */
export interface ComplianceSource {
  lookup(domain: string): Promise<CrmRecord | null>;
}

export interface ScreenRequest {
  domains: string[];
  /** The rep asked to skip companies already in the CRM ("Skip anyone already in our CRM"). */
  skipExisting: boolean;
}

export interface Verdict {
  domain: string;
  allowed: boolean;
  /** Why the company may not be contacted; null when it may. */
  reason: string | null;
  /** What the CRM holds for the company, if anything. */
  record: CrmRecord | null;
}

/**
 * Why a CRM record keeps a company out of the campaign, or null if it may be contacted.
 * Do-not-contact always applies; existing accounts only when the rep asked to skip them.
 * Closed-lost deals are fair game again.
 */
export function exclusionReason(record: CrmRecord | null, skipExisting: boolean): string | null {
  if (!record) return null;
  if (record.status === "do_not_contact") return "On the do-not-contact list";
  if (!skipExisting || record.status === "closed_lost") return null;
  const what = record.status === "customer" ? "Already a customer" : "Already in the CRM pipeline";
  return record.stage ? `${what} (${record.stage})` : what;
}

/** Lowercase, no scheme, path or "www.": "https://www.Acme.example/x" -> "acme.example". */
export function normalizeDomain(input: string): string {
  return input
    .trim()
    .toLowerCase()
    .replace(/^[a-z]+:\/\//, "")
    .replace(/^www\./, "")
    .replace(/[/?#].*$/, "");
}

export async function screen(source: ComplianceSource, request: ScreenRequest): Promise<Verdict[]> {
  const domains = [...new Set(request.domains.map(normalizeDomain).filter(Boolean))];
  return Promise.all(
    domains.map(async (domain) => {
      const record = await source.lookup(domain);
      const reason = exclusionReason(record, request.skipExisting);
      return { domain, allowed: reason === null, reason, record };
    }),
  );
}

/** Acme Trust's fictional CRM and suppression list, from the sandbox. */
export const sandboxComplianceSource: ComplianceSource = {
  async lookup(domain) {
    if (doNotContactDomains.includes(domain)) return { domain, status: "do_not_contact" };
    const account = crmAccounts.find((entry) => entry.domain === domain);
    return account
      ? { domain, companyName: account.companyName, status: account.status, stage: account.stage }
      : null;
  },
};
