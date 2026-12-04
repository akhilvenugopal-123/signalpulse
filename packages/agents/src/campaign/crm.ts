/**
 * The seller's CRM, as the campaign sees it: is this company already an account? The sandbox
 * implementation reads Acme Trust's fictional CRM; a real one would call the CRM's API, and
 * day 6 puts the check behind the A2A compliance agent.
 */
import { crmAccounts, doNotContactDomains } from "@signalpulse/sandbox";

export interface CrmRecord {
  domain: string;
  companyName?: string;
  status: "in_pipeline" | "customer" | "closed_lost" | "do_not_contact";
  stage?: string;
}

export interface Crm {
  lookup(domain: string): Promise<CrmRecord | null>;
}

export const sandboxCrm: Crm = {
  async lookup(domain) {
    if (doNotContactDomains.includes(domain)) return { domain, status: "do_not_contact" };
    const account = crmAccounts.find((entry) => entry.domain === domain);
    return account
      ? {
          domain,
          companyName: account.companyName,
          status: account.status,
          stage: account.stage,
        }
      : null;
  },
};

/**
 * Why a CRM record keeps a company out of the campaign, or null if it may be contacted.
 * Do-not-contact always applies; existing accounts only when the rep asked to skip them.
 * Closed-lost deals are fair game again.
 */
export function crmExclusionReason(record: CrmRecord | null, skipExisting: boolean): string | null {
  if (!record) return null;
  if (record.status === "do_not_contact") return "On the do-not-contact list";
  if (!skipExisting || record.status === "closed_lost") return null;
  const what = record.status === "customer" ? "Already a customer" : "Already in the CRM pipeline";
  return record.stage ? `${what} (${record.stage})` : what;
}
