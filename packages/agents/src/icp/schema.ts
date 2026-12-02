import { z } from "zod";

/**
 * An ideal customer profile (ICP): what the rep's request says about the companies to find.
 *
 * The model fills this in. Every field is either stated in the request or null/empty, so the
 * search never filters on something the rep didn't ask for. Relative dates stay relative
 * ("6 months"); code turns them into calendar dates, because models are unreliable at date math.
 */
export const icpSchema = z.object({
  industry: z
    .string()
    .nullable()
    .describe(
      'Industry or business model of the target companies, e.g. "B2B SaaS". Null if not stated.',
    ),
  hqCountry: z
    .string()
    .nullable()
    .describe('Country where the target companies are based, e.g. "India". Null if not stated.'),
  fundedWithinMonths: z
    .int()
    .min(1)
    .max(60)
    .nullable()
    .describe(
      'Only companies that raised money within this many months, e.g. "in the last 6 months" -> 6, "this past year" -> 12. Null if funding is not mentioned.',
    ),
  minEmployees: z
    .int()
    .min(1)
    .nullable()
    .describe("Smallest company size in employees. Null unless the request gives a number."),
  maxEmployees: z
    .int()
    .min(1)
    .nullable()
    .describe("Largest company size in employees. Null unless the request gives a number."),
  sellsToRegions: z
    .array(z.string())
    .describe(
      'Regions the target companies sell into. Use "US", "EU", "UK", "India" or "SEA" when they fit, otherwise the region or country name. Empty if not stated.',
    ),
  sellsToEnterprise: z
    .boolean()
    .describe("True if the rep wants companies that sell to large enterprises."),
  soc2: z
    .enum(["no_report", "has_report"])
    .nullable()
    .describe(
      'SOC 2 requirement: "no_report" if the companies must not have a SOC 2 report yet, "has_report" if they must have one, null if not mentioned.',
    ),
  excludeCrmAccounts: z
    .boolean()
    .describe("True if the rep asked to skip companies already in their CRM."),
  outreach: z.object({
    draftEmails: z
      .boolean()
      .describe("True if the rep asked for emails or messages to be drafted."),
    angle: z
      .string()
      .nullable()
      .describe(
        'What the outreach should be tied to, in a few words, e.g. "their enterprise push". Null if not stated.',
      ),
  }),
});

export type Icp = z.infer<typeof icpSchema>;
