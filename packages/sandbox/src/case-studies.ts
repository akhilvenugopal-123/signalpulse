/**
 * The demo seller's proof points: Acme Trust customer stories that the copywriter cites in
 * outreach. All customers are fictional.
 *
 * The set is built to make retrieval earn its keep. Each fit company in the demo has one story
 * that matches it closely (same kind of product, same buyer, same compliance need), and there
 * are near misses next to it: a story that shares keywords but not the situation (Carenest's
 * "customer support team"), stories that share the region but not the industry (Billcrest and
 * Reachmint both mention Frankfurt and GDPR), and stories about a different stage (Fleetora
 * already has SOC 2). The retrieval eval (retrievalQueries below) checks the right one comes back.
 */

export interface SellerCaseStudy {
  slug: string;
  title: string;
  customerName: string;
  industry: string;
  /** City, country. */
  hq: string;
  techStack: string[];
  /** One or two sentences. */
  summary: string;
  body: string[];
  /** Headline results. Every number here also appears in the text (a test checks it). */
  metrics: Record<string, number>;
}

export const caseStudies: readonly SellerCaseStudy[] = [
  {
    slug: "deskhive-soc2-us-retail",
    title: "Deskhive unblocks a 900-seat US retail contract with SOC 2 Type I in 5 weeks",
    customerName: "Deskhive",
    industry: "B2B SaaS: customer support software",
    hq: "Bengaluru, India",
    techStack: ["aws", "nextjs", "github"],
    summary:
      "A Bengaluru helpdesk company went from no compliance programme to a SOC 2 Type I report in 5 weeks, and used it to close a 900-seat contract with a US retail chain.",
    body: [
      "Deskhive sells a shared inbox and ticketing tool to support teams. After its Series A it launched an Enterprise plan, and a US retail chain with 900 support agents asked for a SOC 2 report before it would sign. Deskhive had a security page and a penetration test, but no audit and no one who had run one.",
      "With Acme Trust, Deskhive connected AWS, GitHub and Google Workspace on day one. Evidence collection ran automatically, 38 ready-made policies were adapted in a week, and an Acme Trust partner auditor was booked before the controls were finished.",
      "Deskhive had its SOC 2 Type I report in 5 weeks. The retailer's security review, stalled for two months, closed in 9 days, and the 900-seat contract was signed the same quarter. The Type II report followed after a 3-month observation window.",
      "Deskhive now answers security questionnaires from its trust center instead of spreadsheets, cutting the time per questionnaire from 3 days to 4 hours.",
    ],
    metrics: { weeksToType1: 5, securityReviewDays: 9, seats: 900, policies: 38 },
  },
  {
    slug: "hirelane-soc2-us-staffing",
    title: "Hirelane stops losing US staffing deals at the security review",
    customerName: "Hirelane",
    industry: "B2B SaaS: recruiting software",
    hq: "Hyderabad, India",
    techStack: ["aws", "react"],
    summary:
      "A recruiting software company selling to US staffing firms got SOC 2 Type I in 6 weeks and closed two enterprise deals that had stalled at the security review.",
    body: [
      "Hirelane helps staffing firms screen and schedule candidates at volume. Its fastest-growing customers were US staffing agencies, and every large one sent a security questionnaire. Two deals worth a combined $480,000 a year stalled at the security review in a single quarter.",
      "Candidate data made the questions harder: resumes, phone numbers and interview notes. Acme Trust mapped Hirelane's controls for candidate data retention and access reviews, automated evidence from AWS and its applicant database, and gave the team a policy pack written for recruiting software.",
      "Hirelane passed its SOC 2 Type I audit in 6 weeks. Both stalled deals closed within a month, and the sales team now sends the report and a trust center link before a prospect asks.",
      "A year later Hirelane added ISO 27001 for its first European staffing client, reusing 70% of its SOC 2 controls.",
    ],
    metrics: { weeksToType1: 6, stalledDealsUsd: 480000, controlsReusedPct: 70 },
  },
  {
    slug: "billcrest-iso27001-eu",
    title: "Billcrest wins its first German enterprise customer with ISO 27001 in 4 months",
    customerName: "Billcrest",
    industry: "B2B SaaS: invoicing and accounts receivable",
    hq: "Chennai, India",
    techStack: ["azure", "react"],
    summary:
      "An invoicing platform got ISO 27001 certified in 4 months to sign a German manufacturer, answering its GDPR questions from the same controls.",
    body: [
      "Billcrest automates invoicing and collections for mid-sized companies. When a manufacturer in Germany chose it for accounts receivable, the buyer's procurement team asked for ISO 27001 certification and a GDPR data processing review.",
      "Acme Trust ran Billcrest's gap assessment in the first week, found 23 missing controls and tracked each one to done. Data residency in Frankfurt and the processing records the GDPR review asked for came from the same control set.",
      "Billcrest was ISO 27001 certified in 4 months. The German contract was signed, and 3 more EU customers followed within the year, each with a security review under two weeks.",
    ],
    metrics: { monthsToIso: 4, gapsFound: 23, euCustomersAfter: 3 },
  },
  {
    slug: "reachmint-gdpr-eu-enterprise",
    title: "Reachmint passes 14 European enterprise security reviews in its first EU year",
    customerName: "Reachmint",
    industry: "B2B SaaS: email marketing automation",
    hq: "Kochi, India",
    techStack: ["gcp", "vue"],
    summary:
      "A marketing automation company expanding into European enterprises moved EU data to Frankfurt and passed 14 enterprise security reviews in a year.",
    body: [
      "Reachmint sends email campaigns for consumer brands, which means it processes millions of end-customer email addresses. Expanding into Europe meant GDPR, data residency and long security questionnaires from enterprise legal teams.",
      "Acme Trust's continuous monitoring flagged 6 misconfigured storage buckets in the first week, before any auditor saw them. Reachmint moved EU customer data to Frankfurt and documented it as a control with live evidence.",
      "In its first EU year Reachmint passed 14 enterprise security reviews, with an average turnaround of 6 days.",
    ],
    metrics: { securityReviews: 14, avgReviewDays: 6, bucketsFixed: 6 },
  },
  {
    slug: "pipelane-soc2-enterprise-poc",
    title: "Pipelane turns an enterprise proof of concept into a $150,000 contract",
    customerName: "Pipelane",
    industry: "B2B SaaS: developer tools",
    hq: "Pune, India",
    techStack: ["gcp", "github", "okta"],
    summary:
      "A 20-engineer developer tools startup got a SOC 2 Type I report in 4 weeks so an enterprise proof of concept could become a paid contract.",
    body: [
      "Pipelane runs CI pipelines for engineering teams. Its first enterprise proof of concept went well, but the buyer's security team would not approve a paid contract without SOC 2.",
      "With 20 engineers and no security hire, Pipelane used Acme Trust's ready-made policies and automated checks across GitHub, GCP and Okta. Engineers spent about 2 hours a week on compliance.",
      "The SOC 2 Type I report arrived in 4 weeks, and the proof of concept became a $150,000 annual contract.",
    ],
    metrics: { weeksToType1: 4, engineers: 20, engineerHoursPerWeek: 2, contractUsd: 150000 },
  },
  {
    slug: "carenest-hipaa-soc2",
    title: "Carenest cuts audit preparation from 5 months to 7 weeks",
    customerName: "Carenest",
    industry: "B2B SaaS: telehealth for clinics",
    hq: "Bengaluru, India",
    techStack: ["aws", "react"],
    summary:
      "A telehealth platform for US clinics combined HIPAA and SOC 2 in one programme and cut audit preparation from 5 months to 7 weeks.",
    body: [
      "Carenest gives US outpatient clinics video visits, patient messaging and a help desk for patient questions. Every new clinic group asked for HIPAA safeguards and a SOC 2 report, and its customer support team was spending hours on security questionnaires.",
      "Acme Trust mapped HIPAA safeguards and SOC 2 criteria to one shared set of controls, so each piece of evidence counted twice.",
      "Audit preparation fell from 5 months the previous year to 7 weeks, and Carenest signed 12 new clinic groups in the following two quarters.",
    ],
    metrics: { auditPrepWeeks: 7, previousMonths: 5, clinicGroups: 12 },
  },
  {
    slug: "paysetu-bank-due-diligence",
    title: "Paysetu clears its partner bank's due diligence in 10 days",
    customerName: "Paysetu",
    industry: "B2B SaaS: payments",
    hq: "Mumbai, India",
    techStack: ["aws"],
    summary:
      "A payments company passed a partner bank's vendor due diligence by mapping SOC 2 and PCI DSS controls once.",
    body: [
      "Paysetu offers payment links and payouts for online businesses. Its partner bank's annual vendor due diligence ran to 300 questions and took the founders a month each year.",
      "Acme Trust mapped SOC 2 and PCI DSS requirements to a single control set and kept the evidence current, so the due diligence pack could be exported rather than rewritten.",
      "The bank's review finished in 10 days with no open findings, and Paysetu reused the pack for 2 new banking partners.",
    ],
    metrics: { questions: 300, reviewDays: 10, newBankPartners: 2 },
  },
  {
    slug: "fleetora-continuous-monitoring",
    title: "Fleetora's SOC 2 renewal audit closes with zero exceptions",
    customerName: "Fleetora",
    industry: "B2B SaaS: logistics",
    hq: "Noida, India",
    techStack: ["aws", "react"],
    summary:
      "A logistics SaaS that already had SOC 2 used continuous monitoring to catch control drift and finish its renewal audit with zero exceptions.",
    body: [
      "Fleetora already held a SOC 2 Type II report, built by hand with spreadsheets and screenshots. Between audits, controls quietly drifted: offboarded staff kept access, and backups went untested.",
      "Acme Trust's continuous monitoring checks Fleetora's cloud accounts and HR system every day. In the first month it caught 3 drifted controls, each fixed within a day.",
      "Fleetora's renewal audit closed with 0 exceptions, and preparing for it took 2 weeks instead of two months.",
    ],
    metrics: { driftCaught: 3, exceptions: 0, prepWeeks: 2 },
  },
  {
    slug: "learnloop-school-data-privacy",
    title: "Learnloop answers school groups' data privacy questions in a day",
    customerName: "Learnloop",
    industry: "B2B SaaS: school management",
    hq: "Jaipur, India",
    techStack: ["gcp"],
    summary:
      "A school management platform in India used Acme Trust's policy templates to answer student data privacy questions without a formal audit.",
    body: [
      "Learnloop runs attendance, fees and parent messaging for 1,100 schools across India. School groups began asking how student data was protected.",
      "Learnloop adopted Acme Trust's policy templates and access reviews without pursuing a formal audit, and published a plain-language security page for parents.",
      "Data privacy questions from school groups are now answered within 1 day.",
    ],
    metrics: { schools: 1100, answerDays: 1 },
  },
];

export function findCaseStudy(slug: string): SellerCaseStudy | undefined {
  return caseStudies.find((study) => study.slug === slug);
}

/** A search the retrieval eval runs, with the case studies that should come back for it. */
export interface RetrievalQuery {
  id: string;
  query: string;
  /** Case study slugs that answer it; the first is the best. */
  relevant: string[];
  /** What makes the query easy or hard. */
  note: string;
}

export const retrievalQueries: readonly RetrievalQuery[] = [
  {
    id: "supportbay",
    query:
      "Supportbay, helpdesk software from Bengaluru. Launched an Enterprise plan with SAML SSO, audit logs and US or EU data residency. First US enterprise customer, a retail chain moving 600 agents. Hiring a first security lead. SOC 2 planned.",
    relevant: ["deskhive-soc2-us-retail"],
    note: "The demo's first lead, as the copywriter would search for it.",
  },
  {
    id: "talentgrid",
    query:
      "Talentgrid, recruiting software for staffing firms. A US staffing firm moved 400 recruiters to its Enterprise plan. Building a security programme; SOC 2 not yet.",
    relevant: ["hirelane-soc2-us-staffing"],
    note: "The demo's second lead.",
  },
  {
    id: "ledgerkite",
    query:
      "Invoicing and receivables platform from Chennai that signed its first customer in Europe and has to answer ISO 27001 and GDPR questions.",
    relevant: ["billcrest-iso27001-eu"],
    note: "Shares GDPR and Frankfurt-style terms with Reachmint.",
  },
  {
    id: "support-paraphrase",
    query:
      "A customer service platform winning a big American store chain needs an audit report quickly.",
    relevant: ["deskhive-soc2-us-retail"],
    note: "No shared keywords with Deskhive (store chain, American); Carenest mentions customer support.",
  },
  {
    id: "hr-iso-europe",
    query: "HR tech company adding ISO 27001 for its first European client after getting SOC 2.",
    relevant: ["hirelane-soc2-us-staffing"],
    note: "Billcrest is the obvious ISO 27001 + Europe story, but the wrong industry.",
  },
  {
    id: "devtools-poc",
    query:
      "Developer tools startup with a small engineering team; an enterprise trial needs SOC 2 before it converts to a paid contract.",
    relevant: ["pipelane-soc2-enterprise-poc"],
    note: "Trial vs proof of concept.",
  },
  {
    id: "telehealth",
    query: "Telehealth platform for American clinics that must show HIPAA safeguards.",
    relevant: ["carenest-hipaa-soc2"],
    note: "Easy: distinctive terms.",
  },
  {
    id: "bank-due-diligence",
    query: "Payments startup facing its partner bank's vendor due diligence questionnaire.",
    relevant: ["paysetu-bank-due-diligence"],
    note: "Easy: distinctive terms.",
  },
  {
    id: "control-drift",
    query:
      "Already SOC 2 certified, worried that leavers still have access before the renewal audit.",
    relevant: ["fleetora-continuous-monitoring"],
    note: "Leavers vs offboarded staff: meaning, not keywords.",
  },
  {
    id: "eu-email-marketing",
    query: "Email marketing platform moving EU customer data to Frankfurt for GDPR.",
    relevant: ["reachmint-gdpr-eu-enterprise"],
    note: "Billcrest also mentions Frankfurt and GDPR.",
  },
  {
    id: "pci-acronyms",
    query: "PCI-DSS and SOC2 mapped to one control set",
    relevant: ["paysetu-bank-due-diligence"],
    note: "Acronyms written differently from the text (SOC2, PCI-DSS).",
  },
  {
    id: "schools",
    query: "Student data privacy for schools in India",
    relevant: ["learnloop-school-data-privacy"],
    note: "Easy: distinctive terms.",
  },
  // Hard for keyword search: the right story shares almost no words with the query, and a wrong
  // one shares some.
  {
    id: "paraphrase-service-desk",
    query:
      "Service desk vendor courting a nationwide American shopping brand needs an attestation fast.",
    relevant: ["deskhive-soc2-us-retail"],
    note: "Carenest has 'help desk', Reachmint has 'brands'; Deskhive says helpdesk and retail chain.",
  },
  {
    id: "paraphrase-talent",
    query:
      "Talent acquisition software whose clients in America keep sending vendor risk assessments.",
    relevant: ["hirelane-soc2-us-staffing"],
    note: "Paysetu has 'vendor', Billcrest has 'assessment'; Hirelane says recruiting and questionnaires.",
  },
  {
    id: "paraphrase-leavers",
    query: "Ex-employees can still log in to production systems ahead of the yearly re-audit.",
    relevant: ["fleetora-continuous-monitoring"],
    note: "Fleetora says offboarded staff kept access and renewal audit.",
  },
  // Hard for vector search: a lookup by an exact detail, which embeddings blur.
  {
    id: "detail-300-questions",
    query: "the one with 300 questions",
    relevant: ["paysetu-bank-due-diligence"],
    note: "Only the number identifies it; Deskhive and Hirelane are about questionnaires too.",
  },
  {
    id: "detail-okta",
    query: "Okta",
    relevant: ["pipelane-soc2-enterprise-poc"],
    note: "A single product name.",
  },
  {
    id: "detail-kochi",
    query: "customer story from Kochi",
    relevant: ["reachmint-gdpr-eu-enterprise"],
    note: "A city that only appears in one story's header.",
  },
];
