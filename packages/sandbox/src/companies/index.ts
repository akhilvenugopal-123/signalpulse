import type { SandboxCompany } from "../types";
import { ledgerkite } from "./ledgerkite";
import { stockpilot } from "./stockpilot";
import { supportbay } from "./supportbay";
import { talentgrid } from "./talentgrid";
import { tallyverse } from "./tallyverse";

export const companies: readonly SandboxCompany[] = [
  supportbay,
  tallyverse,
  stockpilot,
  ledgerkite,
  talentgrid,
];

export function findCompanyBySlug(slug: string): SandboxCompany | undefined {
  return companies.find((company) => company.slug === slug);
}

export function findCompanyByDomain(domain: string): SandboxCompany | undefined {
  return companies.find((company) => company.domain === domain);
}
