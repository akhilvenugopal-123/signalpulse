/**
 * The sandbox internet: fictional company sites, a news outlet and a job board, plus answer keys
 * describing exactly what a correct research agent should find. Everything is deterministic
 * (dates are evaluated against SANDBOX_AS_OF), so demos and evals behave the same every run.
 */
export * from "./types";
export * from "./constants";
export { companies, findCompanyByDomain, findCompanyBySlug } from "./companies";
export { JOB_TEAMS, jobPostings, jobsForCompany, findJob } from "./jobs";
export { newsArticles, findArticle } from "./news";
export { crmAccounts, doNotContactDomains, complianceStatusFor, type CrmAccount } from "./crm";
export { contactDomains, findContact, type SandboxContact } from "./contacts";
export {
  DEMO_ICP,
  DEMO_SELLER,
  answerKeys,
  findAnswerKey,
  injectionDrillPages,
  matchesDemoIcp,
} from "./answer-keys";
export {
  caseStudies,
  findCaseStudy,
  retrievalQueries,
  type RetrievalQuery,
  type SellerCaseStudy,
} from "./case-studies";
export {
  escapeHtml,
  formatDate,
  jobResponse,
  newsResponse,
  renderJobPosting,
  renderNewsArticle,
  renderSitePage,
  sandboxResponse,
  siteResponse,
  siteSubpageParams,
  type RenderSiteOptions,
  type SandboxResponse,
} from "./render";
export {
  searchCompanies,
  searchHiringSignals,
  searchNews,
  tokenize,
  type CompanySearchFilters,
  type HiringSignalFilters,
} from "./search";
