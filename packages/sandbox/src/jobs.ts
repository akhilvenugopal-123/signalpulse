import type { JobPosting, JobTeam } from "./types";

export const JOB_TEAMS: readonly JobTeam[] = [
  "Frontend",
  "Backend",
  "Mobile",
  "Data",
  "Design",
  "Product",
  "Security",
  "Sales",
  "Operations",
];

/**
 * Open roles. Company careers pages list these same postings, so the hiring-signals API and the
 * careers pages can never disagree.
 */
export const jobPostings: readonly JobPosting[] = [
  // Supportbay: first security hire + US enterprise sales
  {
    id: "sb-security-compliance-lead",
    companySlug: "supportbay",
    title: "Security & Compliance Lead",
    team: "Security",
    location: "Bengaluru (hybrid)",
    postedOn: "2026-10-01",
    summary: "Be our first security hire and own our first SOC 2 Type II audit.",
    responsibilities: [
      "Choose our compliance tooling and audit partner.",
      "Write and roll out our security policies.",
      "Answer enterprise security questionnaires with the sales team.",
    ],
    requirements: [
      "5+ years in security, risk or compliance.",
      "Has taken a company through a SOC 2 or ISO 27001 audit before.",
    ],
  },
  {
    id: "sb-enterprise-ae-us",
    companySlug: "supportbay",
    title: "Enterprise Account Executive, US",
    team: "Sales",
    location: "Remote (US East Coast)",
    postedOn: "2026-09-20",
    summary: "Sell Supportbay Enterprise to support teams of 200+ agents in the US.",
    responsibilities: [
      "Run full sales cycles with enterprise buyers.",
      "Work with security reviews.",
    ],
    requirements: ["4+ years selling B2B SaaS to enterprise customers in the US."],
  },
  {
    id: "sb-backend-engineer",
    companySlug: "supportbay",
    title: "Backend Engineer (Go)",
    team: "Backend",
    location: "Bengaluru (hybrid)",
    postedOn: "2026-10-15",
    summary: "Build data residency and audit logging for Supportbay Enterprise.",
    responsibilities: ["Build multi-region data storage.", "Build the audit log pipeline."],
    requirements: ["3+ years with Go or Java."],
  },

  // Tallyverse: already certified, still hiring security (a trap for hiring-only logic)
  {
    id: "tv-senior-security-engineer",
    companySlug: "tallyverse",
    title: "Senior Security Engineer",
    team: "Security",
    location: "Mumbai",
    postedOn: "2026-09-25",
    summary: "Maintain our SOC 2 Type II and ISO 27001 controls as we grow in the US and UK.",
    responsibilities: [
      "Own control evidence for our annual SOC 2 Type II audit.",
      "Run our vulnerability management programme.",
    ],
    requirements: ["5+ years in security engineering.", "Experience with SOC 2 and ISO 27001."],
  },
  {
    id: "tv-enterprise-ae-uk",
    companySlug: "tallyverse",
    title: "Enterprise Account Executive, UK",
    team: "Sales",
    location: "London",
    postedOn: "2026-10-05",
    summary: "Grow Tallyverse with finance teams at UK mid-market companies.",
    responsibilities: ["Run enterprise sales cycles in the UK."],
    requirements: ["4+ years selling finance software in the UK."],
  },
  {
    id: "tv-frontend-engineer",
    companySlug: "tallyverse",
    title: "Frontend Engineer (React)",
    team: "Frontend",
    location: "Mumbai",
    postedOn: "2026-10-12",
    summary: "Build approval and policy screens for large finance teams.",
    responsibilities: ["Ship product features in React."],
    requirements: ["2+ years with React and TypeScript."],
  },

  // Stockpilot: no security or enterprise roles
  {
    id: "sp-android-engineer",
    companySlug: "stockpilot",
    title: "Android Engineer",
    team: "Mobile",
    location: "Pune",
    postedOn: "2026-10-01",
    summary: "Build offline-first billing for shop owners on low-cost phones.",
    responsibilities: ["Build features in Kotlin.", "Keep the app fast on 2 GB phones."],
    requirements: ["3+ years of Android development."],
  },
  {
    id: "sp-support-executive",
    companySlug: "stockpilot",
    title: "Customer Support Executive (Hindi, Marathi)",
    team: "Operations",
    location: "Pune",
    postedOn: "2026-09-18",
    summary: "Help shop owners get set up and solve billing problems over the phone.",
    responsibilities: ["Answer calls and WhatsApp messages from shop owners."],
    requirements: ["Fluent Hindi and Marathi.", "Patience with first-time software users."],
  },
  {
    id: "sp-backend-engineer",
    companySlug: "stockpilot",
    title: "Backend Engineer",
    team: "Backend",
    location: "Pune",
    postedOn: "2026-10-22",
    summary: "Build the sync service that reconciles offline bills.",
    responsibilities: ["Build and run sync and GST invoice services."],
    requirements: ["3+ years in backend engineering."],
  },

  // Ledgerkite: preparing for its first audit + European sales
  {
    id: "lk-devsecops-engineer",
    companySlug: "ledgerkite",
    title: "DevSecOps Engineer",
    team: "Security",
    location: "Chennai",
    postedOn: "2026-10-09",
    summary: "Secure our Azure platform and help us prepare for our first SOC 2 audit.",
    responsibilities: [
      "Harden our Azure infrastructure and CI pipelines.",
      "Collect the evidence our first SOC 2 audit will need.",
    ],
    requirements: ["3+ years in DevOps or security engineering.", "Experience with Azure."],
  },
  {
    id: "lk-enterprise-ae-europe",
    companySlug: "ledgerkite",
    title: "Enterprise Account Executive, Europe",
    team: "Sales",
    location: "Remote (Netherlands or Germany)",
    postedOn: "2026-11-05",
    summary: "Win large distributors across the European Union.",
    responsibilities: ["Build our European pipeline after our first EU customer."],
    requirements: ["4+ years selling B2B software in Europe."],
  },
  {
    id: "lk-frontend-engineer",
    companySlug: "ledgerkite",
    title: "Frontend Engineer (React)",
    team: "Frontend",
    location: "Chennai",
    postedOn: "2026-10-05",
    summary: "Build invoicing and reconciliation screens used by finance teams all day.",
    responsibilities: ["Ship product features in React and Next.js."],
    requirements: ["2+ years with React and TypeScript."],
  },

  // Talentgrid: building its security programme + US sales engineering
  {
    id: "tg-information-security-engineer",
    companySlug: "talentgrid",
    title: "Information Security Engineer",
    team: "Security",
    location: "Gurugram",
    postedOn: "2026-10-12",
    summary: "Build our security programme towards SOC 2 and ISO 27001.",
    responsibilities: [
      "Set up security monitoring and access reviews.",
      "Lead our readiness work for SOC 2 and ISO 27001.",
    ],
    requirements: ["3+ years in security engineering.", "Experience with AWS security."],
  },
  {
    id: "tg-solutions-engineer-us",
    companySlug: "talentgrid",
    title: "Solutions Engineer, US",
    team: "Sales",
    location: "Remote (US)",
    postedOn: "2026-10-30",
    summary: "Run technical evaluations and security reviews with US staffing firms.",
    responsibilities: ["Run demos and pilots.", "Answer security questionnaires."],
    requirements: ["3+ years as a solutions or sales engineer."],
  },
  {
    id: "tg-backend-engineer",
    companySlug: "talentgrid",
    title: "Backend Engineer (Node.js)",
    team: "Backend",
    location: "Gurugram",
    postedOn: "2026-09-08",
    summary: "Build the scheduling and messaging services behind Talentgrid.",
    responsibilities: ["Build services for scheduling, messaging and reporting."],
    requirements: ["3+ years with Node.js and TypeScript."],
  },
];

export function jobsForCompany(companySlug: string): JobPosting[] {
  return jobPostings.filter((job) => job.companySlug === companySlug);
}

export function findJob(id: string): JobPosting | undefined {
  return jobPostings.find((job) => job.id === id);
}
