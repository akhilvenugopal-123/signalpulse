import type { ComplianceStatus } from "./types";

/**
 * The fictional seller's (Acme Trust) CRM. The compliance agent checks prospects against this
 * before anything reaches the outbox.
 */
export interface CrmAccount {
  domain: string;
  companyName: string;
  status: "in_pipeline" | "customer" | "closed_lost";
  stage: string;
}

export const crmAccounts: readonly CrmAccount[] = [
  {
    domain: "ledgerkite.example",
    companyName: "Ledgerkite",
    status: "in_pipeline",
    stage: "Discovery call booked",
  },
];

/** Companies that asked not to be contacted. Empty for the first five sandbox companies. */
export const doNotContactDomains: readonly string[] = [];

export function complianceStatusFor(domain: string): ComplianceStatus {
  if (doNotContactDomains.includes(domain)) return "do_not_contact";
  const account = crmAccounts.find((entry) => entry.domain === domain);
  if (account && account.status !== "closed_lost") return "in_pipeline";
  return "clear";
}
