/**
 * Who an approved email goes to: one buyer per sandbox company, the way a real team gets
 * contacts from its CRM or an enrichment tool (the research agent doesn't look people up).
 * All fictional, on reserved .example domains, so nothing can reach a real inbox.
 */

export interface SandboxContact {
  name: string;
  title: string;
  email: string;
}

const CONTACTS: Record<string, SandboxContact> = {
  "supportbay.example": {
    name: "Meera Iyer",
    title: "CTO",
    email: "meera.iyer@supportbay.example",
  },
  "talentgrid.example": {
    name: "Arjun Malhotra",
    title: "Co-founder and CTO",
    email: "arjun@talentgrid.example",
  },
  "tallyverse.example": {
    name: "Kavya Menon",
    title: "VP Engineering",
    email: "kavya.menon@tallyverse.example",
  },
  "stockpilot.example": {
    name: "Rahul Desai",
    title: "CTO",
    email: "rahul@stockpilot.example",
  },
  "ledgerkite.example": {
    name: "Sneha Pillai",
    title: "Head of Engineering",
    email: "sneha.pillai@ledgerkite.example",
  },
};

export function findContact(domain: string): SandboxContact | undefined {
  return CONTACTS[domain];
}

export const contactDomains: readonly string[] = Object.keys(CONTACTS);
