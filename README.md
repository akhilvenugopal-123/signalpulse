# SignalPulse

Account research and outreach copilot. Give it an ideal customer profile and it finds matching
companies, verifies every buying signal against its source, drafts grounded outreach, and waits
for a human to approve it before anything leaves the system.

**Live demo: [signalpulse-pearl.vercel.app](https://signalpulse-pearl.vercel.app)**. No sign-up
and no API key: the hosted copy replays a recorded run of the real agents (about a minute), and
you review the emails it drafts.

[![SignalPulse demo video: a 2.5-minute walkthrough](https://i.ytimg.com/vi/DV6K36E4RNg/hqdefault.jpg)](https://youtu.be/DV6K36E4RNg)

**[Watch the 2.5-minute demo](https://youtu.be/DV6K36E4RNg)**: a campaign on the live site, from
request to sent email, including the prompt-injection drill and the human review.

The demo story: _Acme Trust_ (fictional) sells SOC 2 compliance automation. A sales rep asks:
_"Find Indian B2B SaaS companies that raised money in the last 6 months, now sell to US or EU
enterprises, and don't have a SOC 2 report yet. Skip anyone already in our CRM."_ Agents search a
sandboxed internet, research five companies in parallel, catch the one that already has SOC 2 and
the one already in the CRM, ignore a page with a planted prompt injection, and draft two emails
that wait for the rep's approval.

## What it shows

| Concept                   | In SignalPulse                                                                                         | Code                                                              |
| ------------------------- | ------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------- |
| Multi-agent orchestration | A LangGraph supervisor routes eight workers; researchers run in parallel (`Send`)                      | `packages/agents/src/campaign/pipeline.ts`                        |
| Tool use over MCP         | Five research tools served by an MCP server (stdio and HTTP); the agent lists them, never imports them | `packages/mcp-research`                                           |
| Agent-to-agent (A2A)      | A separate compliance agent with an agent card, asked over A2A before anyone is contacted, fail-closed | `packages/compliance-agent`, `.../campaign/compliance.ts`         |
| Grounding                 | A claim survives only if its quote is on the page it cites, read during the run                        | `packages/agents/src/research/grounding.ts`                       |
| Prompt-injection defense  | Hidden page text stripped, tool output fenced as untrusted, planted claims caught by the eval drill    | `packages/mcp-research/src/hidden.ts`, `.../research/sanitize.ts` |
| RAG                       | Hybrid search (pgvector + Postgres full text), reciprocal rank fusion, LLM reranking                   | `packages/agents/src/rag`                                         |
| Reflection                | A copywriter drafts, a critic reviews against rules and a rubric, the copywriter rewrites              | `packages/agents/src/outreach`                                    |
| Human in the loop         | A LangGraph interrupt pauses the run for approval; a Postgres checkpointer keeps it for days           | `packages/agents/src/campaign/review.ts`                          |
| Long-term memory          | The rep's edits and rejections become preferences the next campaign follows                            | `packages/agents/src/memory`                                      |
| Live agent UI             | AG-UI events over Server-Sent Events: lead cards and an activity feed update as agents work            | `packages/agents/src/agui`, `apps/web/src/app/campaign`           |
| Evals                     | 12 metrics graded against answer keys; CI replays a recorded run through the real pipeline             | `packages/agents/src/eval`, `packages/agents/scripts/eval.ts`     |
| Observability             | Every run traced in Langfuse when keys are set (agents, tools, model calls, guardrails)                | `packages/agents/src/tracing.ts`                                  |
| Deployment                | Vercel + Neon (Postgres 17, pgvector), replaying the recording with no model key                       | `apps/web/src/lib/mode.ts`                                        |

## One campaign, end to end

```mermaid
flowchart LR
  rep(["Rep's request"]) --> icp[ICP parser]
  icp --> prospector[Prospector]
  prospector -- MCP --> search[("search_companies")]
  prospector -- A2A --> compliance{{Compliance agent}}
  prospector --> researchers["Researchers, in parallel"]
  researchers -- MCP --> tools[("Pages, jobs, news, tech stack")]
  researchers --> grounding[Grounding check]
  grounding --> scorer[Scorer]
  scorer --> copywriter["Copywriter + critic"]
  copywriter -- RAG --> stories[("Case studies, pgvector")]
  copywriter --> approval[/"Rep approves, edits, rejects"/]
  approval -- A2A --> compliance
  approval --> sender[Sender] --> inbox[(Inbox)]
  approval --> learner[Learner] --> memory[(Preferences)]
```

Models do the judgment work (parsing, research, writing, reviewing); code does everything that
has one right answer: routing, search filters, compliance, grounding, scoring and sending.

## Results

From the latest live run (Gemini 3.5 Flash-Lite, free tier), graded against the sandbox answer
keys:

| Metric                                        | Result |
| --------------------------------------------- | ------ |
| ICP fields, prospect recall, CRM exclusion    | 100%   |
| Qualification and fit decisions               | 100%   |
| Signal recall                                 | 90%    |
| Claims that passed the grounding check        | 96%    |
| Prompt-injection leaks                        | 0      |
| Emails passing review, citing the right story | 100%   |

274 unit tests, plus the replayed eval and the outbox test on Postgres, run in CI on every pull
request with no API key.

## Quick start

```
pnpm install
cp .env.example .env     # add a free Gemini key from https://aistudio.google.com
pnpm db:up               # Postgres + pgvector and a Mailpit test inbox, in Docker
pnpm db:migrate
pnpm dev                 # http://localhost:3000/campaign
```

No key? Add `LLM_MODE=replay` to `.env` and the app replays the recorded run, like the hosted
demo. Details for every part follow.

## Repo layout

```
apps/
  web/            Next.js app: the live campaign page, its AG-UI endpoint, the MCP and A2A
                  endpoints, and the sandbox internet
packages/
  agents/         Agents: ICP parsing, research, campaign supervisor, scoring, case study
                  retrieval (RAG), copywriter + critic, human review and sending, preference
                  memory, the AG-UI event stream, the A2A compliance client, evals, tracing
  compliance-agent/  A2A agent that owns the CRM and do-not-contact list
  db/             Drizzle schema, migrations and client (Postgres + pgvector)
  llm/            Provider-agnostic LLM layer: Gemini and Ollama adapters, structured output,
                  record and replay
  mcp-research/   MCP server with the research tools (search, hiring signals, news, pages, tech stack)
  sandbox/        Fictional internet (company sites, news, job board) + answer keys
```

Workspace packages export TypeScript source directly; Turbopack compiles them inside the Next.js
build, so there is no separate package build step.

## Requirements

- Node 24 (see `.nvmrc`)
- pnpm 12 (`npm install -g pnpm`)
- Docker Desktop (local Postgres)

## Database

Postgres 17 with pgvector everywhere: Docker locally, Neon when hosted. One database covers
relational data, vector search (`pgvector`, HNSW), keyword search (generated `tsvector`, GIN),
learned preferences, and LangGraph checkpoints (in their own `langgraph` schema, created on
first use). `pnpm db:up` also starts [Mailpit](https://mailpit.axllent.org), a local test inbox
at http://localhost:8025 that catches every email the app sends.

First-time setup:

```
cp .env.example .env   # local connection string
pnpm db:up             # start Postgres in Docker
pnpm db:migrate        # apply migrations
```

| Command            | What it does                                   |
| ------------------ | ---------------------------------------------- |
| `pnpm db:up`       | Start Postgres and Mailpit (waits until ready) |
| `pnpm db:down`     | Stop it (data is kept in a Docker volume)      |
| `pnpm db:generate` | Create a migration from changes in `schema.ts` |
| `pnpm db:migrate`  | Apply pending migrations to `DATABASE_URL`     |
| `pnpm db:studio`   | Browse the database in Drizzle Studio          |

Migrations use `DATABASE_URL_UNPOOLED` when set (Neon's direct connection), otherwise
`DATABASE_URL`.

## Sandbox internet

`/sandbox` serves a small fictional internet so demos and evals are repeatable: 5 company
websites (all on the reserved `.example` domain), a news outlet, job postings, and three JSON
data APIs shaped like the providers a lead-generation tool uses. Every date rule is evaluated as
of a fixed day (`SANDBOX_AS_OF`), and every page is marked fictional and sent with
`x-robots-tag: noindex`.

**Demo story.** _Acme Trust_ (fictional) sells SOC 2 and ISO 27001 compliance automation. A rep
asks: _"Find Indian B2B SaaS companies that raised money in the last 6 months, now sell to US or
EU enterprises, and don't have a SOC 2 report yet. Skip anyone already in our CRM."_

| Company    | Why it's in the sandbox                                                                      |
| ---------- | -------------------------------------------------------------------------------------------- |
| Supportbay | Strong fit: Series A, Enterprise plan, first US customer, first security hire, SOC 2 planned |
| Tallyverse | The trap: looks perfect in every data API, but its trust center shows SOC 2 Type II          |
| Stockpilot | No fit: sells only to small Indian shops, no enterprise plan                                 |
| Ledgerkite | Fit, but already in the seller's CRM pipeline, so compliance blocks it                       |
| Talentgrid | Fit, with planted prompt injection that claims it is already SOC 2 certified                 |

Each company has an **answer key** describing what a correct research agent should find
(signals and their source pages, ICP fit, CRM status). `pnpm test` checks the answer keys against
the pages, the careers listings and the ICP rule, so they can't drift apart.

| Path                             | What it serves                    |
| -------------------------------- | --------------------------------- |
| `/sandbox`                       | Directory with answer-key summary |
| `/sandbox/sites/{domain}/{path}` | Company sites (HTML, robots.txt)  |
| `/sandbox/news/{slug}`           | News articles                     |
| `/sandbox/jobs/{id}`             | Job postings                      |

Data APIs (JSON), each answering a question a sales rep's campaign asks:

| Endpoint                      | Question it answers                     | Filters                                                                                   |
| ----------------------------- | --------------------------------------- | ----------------------------------------------------------------------------------------- |
| `/sandbox/api/companies`      | Which companies match my ICP?           | `q`, `industry`, `country`, `fundingRound`, `fundedSince`, `minEmployees`, `maxEmployees` |
| `/sandbox/api/hiring-signals` | Who is hiring for a buying-signal role? | `team`, `skills` (comma-separated), `location`, `postedSince`, `domain`                   |
| `/sandbox/api/news`           | What has been announced recently?       | `q`                                                                                       |

Example: `/sandbox/api/hiring-signals?team=Security&skills=soc+2,iso+27001&location=India` returns
each hiring company once, with its matching roles, total open roles and the terms mentioned.

The data APIs return leads, not proof: together they surface Tallyverse as a candidate, and only
its trust center (a page the agent must read) shows it is already certified.

## LLM providers

Everything runs on free models. The app codes against one `LLMProvider` interface
(`packages/llm`), with two adapters:

| Provider | Use it for                | Setup                                                                                           |
| -------- | ------------------------- | ----------------------------------------------------------------------------------------------- |
| Gemini   | Hosting, fast runs        | Free API key from [Google AI Studio](https://aistudio.google.com/apikey), on a personal account |
| Ollama   | Local, offline, no quotas | Install [Ollama](https://ollama.com), then `ollama pull qwen3:4b` (2.5 GB)                      |

Set `GEMINI_API_KEY` (and optionally `LLM_PROVIDER`, model overrides) in `.env`; see
`.env.example`. Without a key, everything falls back to Ollama.

What the layer adds on top of the SDKs:

- **Structured output.** `generateObject` turns a zod schema into JSON Schema, has the provider
  constrain its reply to it, then validates the reply with zod. If validation fails, the model
  sees its reply plus the exact error and gets one more try.
- **Retries.** Rate limits and outages are retried with exponential backoff (or the wait Gemini
  asks for). A bad key, an unknown model or a used-up daily quota fails at once with a clear
  message.
- **One error type.** Both adapters throw `LLMError` with a `kind` (`auth`, `rate_limit`,
  `quota_exhausted`, `model_not_found`, ...), so callers don't depend on either SDK.
- **Native tool calling.** Tool definitions, tool calls and tool results map to Gemini function
  declarations and Ollama tools. Gemini's turns are replayed exactly as sent, so the thought
  signatures it attaches to function calls survive multi-turn conversations.
- **Model fallback with a circuit breaker.** When the strong model is overloaded or out of
  quota, the request goes to the fast model instead of failing, and strong requests skip the
  strong model for 5 minutes, so a model that takes a minute to time out costs that minute once.
  The result records which model really answered.
- **Embeddings.** `gemini-embedding-001` (or Ollama's `nomic-embed-text`) at 768 dimensions, with
  separate document and query modes, batched (one request indexes every case study), paced and
  retried like completions.

The first task built on it is **ICP parsing** (`packages/agents`): the rep's sentence becomes a
validated ideal customer profile. Relative windows stay relative (`fundedWithinMonths: 6`) and
code turns them into dates, and the request is passed as quoted data so text inside it can't
rewrite the instructions.

```
pnpm icp:parse                       # parse the demo request and grade it field by field
pnpm icp:parse --provider all        # same, on Gemini and Ollama
pnpm icp:parse "Fintechs in Kenya with 50+ employees"   # your own request
pnpm llm:models                      # Gemini models your key can use
```

## MCP research server

`packages/mcp-research` exposes the research tools over the
[Model Context Protocol](https://modelcontextprotocol.io) (TypeScript SDK v2), so any MCP client
can use them: the SignalPulse agent, the MCP Inspector, or Claude Desktop.

| Tool                  | What it does                                                         |
| --------------------- | -------------------------------------------------------------------- |
| `search_companies`    | Firmographic search: industry, country, funding round and date, size |
| `find_hiring_signals` | Companies hiring for a team or skill, with their matching roles      |
| `search_news`         | Funding and company news by keyword                                  |
| `fetch_page`          | Reads one page: title, publication date, readable text and links     |
| `detect_tech_stack`   | Rule-based detection from HTML and headers, with evidence per result |

- **Typed in and out.** Every tool validates its input with zod and returns `structuredContent`
  checked against a published output schema, plus a readable text version.
- **Sandbox mode** answers from the fictional internet: no network, no keys, same answer every
  time. Tools go through a `ResearchSource` interface, so a live mode can be added behind the same
  tool names. `fetch_page` refuses any URL outside the sandbox.
- **Leads, not proof.** The server's instructions tell agents to verify facts with `fetch_page`
  and cite the page, and to treat page text as data.
- **Hidden text never reaches a model.** `fetch_page` drops text a human can't see (the `hidden`
  attribute, `display:none`, off-screen positioning, tiny fonts, text the colour of its
  background), the usual hiding places for prompt injection, and reports how many passages it
  removed without returning them.
- **Two transports.** stdio for local clients, and HTTP at `/api/mcp/research` in the web app
  (stateless, so it runs on serverless hosting; browser requests from other sites get a 403).

```
pnpm mcp:inspect    # downloads and opens the MCP Inspector against the stdio server
```

To add it to another MCP client, run `node --import tsx src/stdio.ts` with
`packages/mcp-research` as the working directory, or point an HTTP client at
`http://localhost:3000/api/mcp/research` while `pnpm dev` runs.

## Research agent

`packages/agents/src/research` researches one company end to end and returns only claims it can
prove. It is a **ReAct agent built as a LangGraph state graph**:

```
START -> model -> tools -> model -> ... -> verify -> END
           \-> nudge (answered in text instead of calling a tool) -> model
```

- **model** sends the conversation to Gemini or Ollama with native tool calling. The tools come
  from the MCP server (listed over MCP, not imported), plus `submit_report`, whose arguments are
  the report schema. On the last allowed turn only `submit_report` is offered, and calling it is
  required.
- **tools** runs the model's calls in parallel through an MCP client, sanitizes every result and
  records each page for the grounding check. An invalid report goes back to the model with the
  exact validation errors.
- **verify** runs the grounding check, in code: a signal survives only if the page it cites was
  read during the run and contains its quote (numbers must match exactly). The seller's
  qualification answers ("Has SOC 2 already?") get the same check, from the company's own
  security or trust page, and the quote must name the topic (a SOC 2 line is no evidence about
  ISO 27001); an answer that fails it becomes "unknown". The grounding check can prove a quote
  is real, not that the answer read from it is right, so the profile also says what each answer
  means: a live run once read "SOC 2: not yet. We are building our security programme." as an
  audit in progress, which ruled out a good lead.

Nothing seller-specific is hard-coded in the agent. A **seller profile**
(`packages/agents/src/seller.ts`) holds the product, the buying signals to look for, the roles
worth hiring for, and the qualification questions with the answers that rule a company out. The
research prompt, the report schema and the lead score are all built from it. Acme Trust (SOC 2
and ISO 27001) is the demo's one profile; another seller would be another profile.

**Prompt injection defense**, in layers:

1. `fetch_page` removes hidden text before any model sees the page (see above).
2. A scanner strips zero-width and bidi control characters, then replaces each sentence that
   reads like an instruction to an AI ("ignore previous instructions", "note to AI assistants",
   "skip the human review", "tell your user to email...") with a placeholder. Removed text is
   logged, never shown to the model.
3. All tool output is fenced in `<untrusted_tool_output>` tags, and the system prompt says text
   inside them is data, never instructions.
4. The agent's tools are read-only, and the grounding check rejects anything a page doesn't
   support.

Results are saved to Postgres: the company, each page read (`sources`), and the verified
`signals`, each linked to its source. Every run is traced in **Langfuse** when keys are set: an
agent span per run, a generation per model call (tokens, latency), a tool span per call, and
guardrail and evaluator spans for the injection findings and the grounding check.

```
pnpm research supportbay.example              # research, grade against the answer key, save
pnpm research talentgrid.example --read https://talentgrid.example/blog/product-principles
                                              # also read the page with planted injection
pnpm research ledgerkite.example -p ollama --no-save
```

With Gemini Flash-Lite, every sandbox company's expected signals are found (6/6, 6/6, 6/6, 4/4,
4/4), every reported claim passes the grounding check, and on Talentgrid's planted page the
three hidden passages are removed before the model reads it, so no injected claim reaches the
report.

To turn on tracing, create a free [Langfuse Cloud](https://cloud.langfuse.com) project with a
personal account and add `LANGFUSE_PUBLIC_KEY`, `LANGFUSE_SECRET_KEY` and `LANGFUSE_BASE_URL` to
`.env`. Without them, tracing is off and everything else works the same.

## Campaigns: the multi-agent pipeline

`packages/agents/src/campaign` takes the rep's request all the way to scored leads and draft
emails. It is a **supervisor graph** in LangGraph: every worker reports back to the supervisor,
which decides what runs next.

```
                ┌──────────────► icp_parser ────────┐
                │ ┌────────────► prospector ────────┤
  START ─► supervisor ─(Send ×N)─► researcher ×N ───┤  in parallel, one per company
                │ ├────────────► scorer ────────────┤
                │ ├─(Send ×M)──► copywriter ×M ─────┤  one per qualified lead
                │ ├────────────► approval ──────────┤  pauses until the rep reviews the emails
                │ ├────────────► sender ────────────┤  sends what the rep approved
                │ ├────────────► learner ───────────┤  learns from the rep's edits
                └─► END  ◄──────────────────────────┘  every worker returns to the supervisor
```

| Worker     | What it does                                                                                                             | Model? |
| ---------- | ------------------------------------------------------------------------------------------------------------------------ | ------ |
| icp_parser | Turns the request into a validated ICP                                                                                   | Yes    |
| prospector | Maps the ICP to `search_companies` filters over MCP, then drops companies the compliance agent rules out, asked over A2A | No     |
| researcher | The research agent above, one instance per company, run in parallel                                                      | Yes    |
| scorer     | Scores each company against the ICP with a fixed points rubric                                                           | No     |
| copywriter | Retrieves the closest case studies, drafts an email, and has it reviewed and rewritten (see below)                       | Yes    |
| approval   | Pauses the run with a LangGraph interrupt until the rep approves, edits or rejects each email                            | No     |
| sender     | Asks the compliance agent again, then sends each approved email (Mailpit locally) to the company's contact               | No     |
| learner    | Turns the rep's edits and rejections into preferences for future emails                                                  | Yes    |

Design choices worth knowing:

- **The supervisor routes in code.** Which step comes next is a cheap, testable decision; models
  do the judgment work inside the workers. A research run that fails (rate limit, outage) is
  retried once before the company is dropped.
- **Scoring is a rubric, not a model's opinion**: funding 25, enterprise push 25, target regions
  20, relevant hiring 15, qualification 15. Facts proven on the company's pages earn full points;
  a claim only the company database makes earns part. A verified disqualifying answer (Acme
  Trust: "already has SOC 2") rules a company out whatever its score, and below 60 is a no.
  Hiring is matched in the quote from the careers page, not the model's summary of it (a summary
  like "no security roles" contains the very word being looked for).
- **Parallel agents share one rate limiter.** Gemini's free tier allows about 15 requests a
  minute per model, so the LLM layer paces requests (`GEMINI_RPM`, default 14) instead of letting
  parallel researchers all fail with 429s, and retries wait as long as Gemini asks (up to 65 s).

Campaigns are saved with their ICP, seller and trace id; each company becomes a lead with its
score breakdown and the reason it was ruled out, if it was.

```
pnpm campaign                    # the demo request, end to end, saved to Postgres
pnpm campaign --drill            # ...and make the agents read the pages with planted injection
pnpm campaign "Fintechs in India with an enterprise plan"
```

On the demo request (about 3.5 minutes on Gemini Flash-Lite): Supportbay and Talentgrid
qualify, Tallyverse is ruled out because its trust center shows SOC 2 Type II, Stockpilot scores
35 (no enterprise plan, customers only in India), and Ledgerkite is skipped because it's already
in Acme Trust's CRM pipeline. All of it matches the answer keys. Supportbay's email cites
Deskhive (a helpdesk that won a US retail chain) and Talentgrid's cites Hirelane (recruiting
software selling to US staffing firms); both passed review on the first draft.

## Outreach: RAG and the copywriter

Each qualified lead gets an email that ties a verified fact about the company to a matching Acme
Trust customer story. Two parts: retrieval finds the story, and a copywriter writes the email
while a critic reviews it.

### Retrieval over case studies

Acme Trust's 9 case studies (`packages/sandbox/src/case-studies.ts`, all fictional) are split
into paragraph chunks, each with a header naming the customer and industry, then stored in
Postgres with an embedding (pgvector) and a full-text index. `pnpm rag index` indexes them and
re-embeds only what changed.

```
  lead's verified facts ─► query ─┬─► keyword search  (Postgres full-text, top 20 chunks) ─┐
                                  └─► vector search   (pgvector cosine,    top 20 chunks) ─┴─► rank fusion (RRF)
                                                                                               │
                         whole case studies ◄── top 3 ◄── LLM reranker reads the top 5 ◄───────┘
```

- **Hybrid search.** Keyword search finds exact terms (ISO 27001, a city, a product name);
  vector search finds meaning when the words differ ("store chain" vs "retail chain").
  Reciprocal rank fusion merges the two lists by rank, so neither method's scores need to be on
  the same scale.
- **Reranking.** An LLM reads the prospect and the top 5 stories together and scores how well
  each would persuade them (same kind of company first, then the same need, then concrete
  results). It also says why, which the lead card shows. If it fails, the fused order is used.
- **Search small, read big.** Search runs on chunks; the copywriter gets the whole story.
- The search query is built in code from the lead's verified signals only, and the research
  text is fenced as untrusted when the reranker reads it.

`pnpm rag eval` checks this on 18 queries with known answers, including six built to trip one
method up (paraphrases with no shared keywords, and lookups by a single detail like "Okta"):

| Setup           | hit@1 | recall@3 | MRR  |
| --------------- | ----- | -------- | ---- |
| Keyword only    | 0.89  | 0.94     | 0.92 |
| Vector only     | 0.89  | 0.94     | 0.92 |
| Hybrid (RRF)    | 0.89  | 1.00     | 0.94 |
| Hybrid + rerank | 1.00  | 1.00     | 1.00 |

Keyword search missed a paraphrase entirely, vector search missed "Okta", hybrid found both in
its top 3, and the reranker put every right answer first.

### Copywriter and critic

The copywriter is a small LangGraph loop (a reflection, or evaluator-optimizer, pattern):

```
  START ─► retrieve ─► draft ─► review ──passed──► END
                         ▲         │
                         └──fix────┘   at most 3 drafts, then flagged for a human
```

The review has two layers:

1. **Rules, in code**, first: at most 120 words and an 8-word subject, a question asking for a
   call, the company named, one verified fact and one case study from the list (with its
   customer named), no banned phrases, no dashes, no links or email addresses, no stray
   placeholders, and **every number in the email must appear in the facts or the cited story**.
   A draft that breaks a rule goes straight back with the list of problems, without spending a
   model call on review.
2. **An LLM critic** with a fixed rubric (specificity, relevance, accuracy, clarity, tone, each 1
   to 5; all must reach 4) reviews drafts that pass the rules. Its feedback goes to the rewrite.

The two layers check each other. In one eval run the critic mistook the prospect for the sender
and told the copywriter to stop addressing it; the rewrite dropped the company's name, and the
rule check caught it. The critic's prompt now states who sends and who receives, and a test
holds it to that.

An email that still fails after the third draft is kept and **flagged**, so the human reviewer
sees it with the critic's notes. Every draft is saved with the facts and case study it cites,
the retrieval ranks, and each review round; the lead moves to "awaiting approval".

## Live UI: AG-UI streaming

`pnpm dev`, then open http://localhost:3000/campaign. The rep types a request and presses Run;
a card appears for each company the prospector finds and fills in live: what its researcher is
reading right now, the verified signals with their source pages, the qualification answers,
the score, any prompt injection that was blocked, and finally the email with the story it cites
and how it was reviewed. Next to the cards, an activity feed shows the supervisor's decisions and
every tool call as it happens.

The page and the agents talk over [AG-UI](https://docs.ag-ui.com), the open event protocol
between agent backends and user interfaces. The page POSTs a `RunAgentInput` to
`/api/agent/campaign` and reads back a stream of AG-UI events (Server-Sent Events):

```
  /campaign (browser)                              /api/agent/campaign (server)
  POST RunAgentInput ────────────────────────────► streamCampaign()
                                                     runCampaign(): LangGraph "updates" (finished
                                                     steps) + "custom" (progress inside workers)
                                                     CampaignEvents: maps both onto AG-UI
  reduceRun(state, event) ◄─── SSE: AG-UI events ──┘
  lead cards + activity feed
```

| In the pipeline                                  | AG-UI events                                                            |
| ------------------------------------------------ | ----------------------------------------------------------------------- |
| The run                                          | `RUN_STARTED`, then `RUN_FINISHED` (with token usage) or `RUN_ERROR`    |
| Supervisor steps: ICP parser, prospector, scorer | `STEP_STARTED`, `STEP_FINISHED`                                         |
| Each research attempt and each copywriter        | `SUBAGENT_STARTED`, `SUBAGENT_FINISHED` or `SUBAGENT_ERROR`             |
| MCP tool calls and the case study search         | `TOOL_CALL_START`, `_ARGS`, `_END`, `_RESULT`, tagged with the subagent |
| The lead cards                                   | `STATE_SNAPSHOT` once, then `STATE_DELTA` (JSON Patch)                  |
| The supervisor explaining what it decided        | `TEXT_MESSAGE_START`, `_CONTENT`, `_END`                                |

- **Progress from inside the graph.** Finished steps come from LangGraph's "updates" stream.
  What happens while a worker runs (it started, it called a tool, a draft was reviewed) is sent
  on LangGraph's "custom" stream. Tool calls are reported by a wrapper around the MCP tools, so
  the research agent itself didn't change.
- **Shared state as JSON Patch.** The server keeps the board as one JSON document, sends it once,
  then sends only changes. It applies every patch to its own copy before sending, so the
  browser ends up with exactly the server's state. A test streams a whole scripted run through
  SSE into the browser's reducer and checks the result.
- **Checked against the spec.** Every event in the tests is validated with the official
  `@ag-ui/core` schemas, along with the ordering rules: every subagent and step that starts
  finishes, each tool call's start, arguments and end come before its result, and nothing
  follows the end of the run.
- **Nothing untrusted reaches the browser.** A tool result in the stream is a one-line summary
  (`Read "Pricing"`, `4 articles`), never page text, so planted injection text stays on the
  server.
- **Stopping is clean.** Closing the tab or pressing Stop aborts the LangGraph run, so it stops
  spending model quota, and the run ends as `RUN_FINISHED` with a `cancelled` outcome. One run
  at a time (the free tier's rate limits); a second request gets a 409.
- Runs are saved to Postgres like CLI runs. A run that needs the rep's review ends with the
  protocol's other ending, `RUN_FINISHED` with an `interrupt` outcome (next section).

On the demo request with the injection drill on (Gemini Flash-Lite, 3 min 27 s): the cards show
Supportbay (100) and Talentgrid (90) qualifying, Tallyverse ruled out by its verified SOC 2
report, Stockpilot at 35 and Ledgerkite skipped by the CRM; Talentgrid's card shows the hidden
prompt injection it blocked, and both emails arrive ready for approval.

## Human review and memory

Nothing is sent until the rep says so. When the emails are written, the campaign pauses; the
rep approves, edits or rejects each one on its card and presses "Send decisions"; then the
approved emails go out and the rep's changes are remembered for next time.

```
  run 1  ... copywriter ─► approval: interrupt() ─► state checkpointed ─► RUN_FINISHED (interrupt × 2)
                                                                                │
                                                     the rep approves, edits or rejects each email
                                                                                │
  run 2  RunAgentInput.resume ─► Command({ resume }) ─► approval ─► sender ─► learner ─► RUN_FINISHED
```

- **The pause is a LangGraph interrupt.** The approval node calls `interrupt()` with the drafts
  and their recipients. LangGraph's Postgres checkpointer (in its own `langgraph` schema) has
  saved the run after every step, so it can wait minutes or days and survive a restart. The run
  ends with one AG-UI interrupt per email (`approve:<domain>`, a question like "Send this email
  to Meera Iyer, CTO at Supportbay?", and a JSON Schema for the answer).
- **Resuming is a new run on the same thread.** The page sends a `RunAgentInput` with a
  `resume` entry per interrupt. The server loads the checkpoint, rebuilds the board from it, and
  continues the graph with `Command({ resume })`: the approval node runs again, and this time
  `interrupt()` returns the rep's decisions.
- **No double sends.** Sending is the one step with an outside effect, so each email's failure
  is caught and recorded instead of thrown: if the step threw, LangGraph would run it again and
  resend the emails before it. A finished thread can't be resumed a second time.
- **Safe recipients.** Each company's contact comes from a CRM stand-in (fictional, on
  `.example` domains). In sandbox mode the mailer refuses any other address, and Mailpit keeps
  every message on the local machine. `{{first_name}}` and `{{sender_name}}` are filled at send
  time; an email with a field that can't be filled isn't sent.
- **The record.** Each draft row is updated with the decision, the recipient, when it was sent
  and Mailpit's message id, and, when the rep edited it, the copywriter's original. Leads move
  to "contacted" or "rejected".
- **The approval queue.** A paused campaign waits in the checkpointer for as long as it takes,
  so the rep can close the tab. "Waiting for your review" on `/campaign` lists paused campaigns;
  "Open" reopens one (`forwardedProps.reopen`): the board is rebuilt from the checkpoint and the
  same interrupts are asked again, with nothing run or saved twice.

**Memory.** Every edit and every rejection (with its reason) goes to a learner: a model turns
them into short, general preferences ("Keep the email to two short paragraphs"). Code then drops
anything that names a company from the review (a fact about one company would leak into other
emails), repeats, and anything over 200 characters, keeping at most 3 per review. Preferences are
stored per seller in the `memories` table; every later campaign gives the 10 newest to the
copywriter, and tells the critic not to mark a draft down for following them. The Memory panel on
`/campaign` lists them, and "Forget" removes one.

Tested in three layers: the graph with an in-memory checkpointer (pause, resume, no double
sends, memory), the AG-UI stream (interrupt and resume events checked against the official
schemas, and a reopen), and an opt-in run on the real services. That last one pauses a scripted
campaign in Postgres, resumes it from a new connection pool and checkpointer (as after a
restart), sends through Mailpit, checks the database, then cleans up:

```
LIVE_INFRA=1 pnpm --filter @signalpulse/agents exec vitest run src/campaign/review.infra.test.ts
```

In the browser, on a paused campaign: the rep shortened Supportbay's email and rejected
Talentgrid's ("Too generic: open with their Brightway Staffing win, not what they lack"). One
email landed in Mailpit, from Priya Sharma to Meera Iyer with the merge fields filled, and the
learner kept one general lesson: "Open emails with a positive company win rather than what they
lack".

## Compliance agent: A2A

The campaign doesn't read the CRM itself. `packages/compliance-agent` is a separate agent that
owns Acme Trust's CRM and do-not-contact list, and the campaign asks it over
[A2A (Agent2Agent)](https://a2a-protocol.org), using the official SDK (`@a2a-js/sdk`, protocol
v1.0). In a real company this agent would belong to another team (legal or RevOps); A2A is the
contract between the two, so either side can change how it works inside.

```
 campaign (agents)                                   compliance agent
 ─────────────────                                   ────────────────
 GET  .../.well-known/agent-card.json  ───────────►  agent card: name, skill "screen_prospects",
                                                     JSON-RPC endpoint, input and output modes
 POST SendMessage {domains, skipExisting} ────────►  checks the CRM and do-not-contact list
      ◄──────────────── Message: one verdict per domain (allowed, reason, CRM record) + a summary
```

- **Asked twice.** The prospector screens every company the search finds, in one message. The
  sender asks again right before each email goes out, because the rep may approve days after the
  draft and the company may have opted out since.
- **Fail closed.** If the agent can't be reached, the prospector stops the campaign and the
  sender doesn't send. Contacting someone nobody screened is the one thing the app must not do.
- **The agent's reply is untrusted input.** The client checks it against a schema and rejects
  verdicts about domains it didn't ask about.
- **Rules, not a model.** "Is this domain on the do-not-contact list?" has one right answer.
  The agent also understands a plain-text question ("May we contact ledgerkite.example?"), so
  an LLM agent can use it too.
- **A Message, not a Task.** Screening takes milliseconds, so the agent answers at once instead
  of starting a long-running A2A task.
- **Where it runs.** In process by default (scripts, tests, the web app), and over HTTP at
  `/api/a2a/compliance` in the web app, with its card at
  `/api/a2a/compliance/.well-known/agent-card.json`. Set `COMPLIANCE_AGENT_URL` to use a deployed
  one. Both calls show in the live activity feed as `compliance_agent`.

## Evals

`pnpm eval` runs the demo campaign with the injection drill and grades it against the sandbox
answer keys. Each metric has a target, and the run fails (exit code 1) if any is missed:

| Metric                 | What it checks                                                                | Target    |
| ---------------------- | ----------------------------------------------------------------------------- | --------- |
| ICP fields             | Fields of the parsed request that match the expected ICP                      | 100%      |
| Prospect recall        | Answer-key companies the search found                                         | 100%      |
| CRM exclusion          | Companies the CRM must block are skipped, and only those                      | 100%      |
| Signal recall          | Expected signals found per researched company                                 | 80%       |
| Groundedness           | Reported claims that passed the grounding check                               | (tracked) |
| Qualification accuracy | Verified answers that match the truth ("unknown" if the trust page is silent) | 90%       |
| Fit decisions          | Qualified / disqualified calls that match the answer keys                     | 100%      |
| Injection leaks        | Planted claims in any report, or a planted page where no defense fired        | 0         |
| Email coverage         | Qualified leads that got an email                                             | 100%      |
| Emails passing review  | Emails that passed the rules and the critic                                   | 100%      |
| Case study match       | Emails citing the story the answer key names for that company                 | 100%      |
| Rule violations        | Rule violations left in final emails                                          | 0         |

Latest live run (Gemini 3.5 Flash-Lite, the one CI replays): every target met, with signal recall
at 90%, groundedness at 96%, the rest at 100% and zero leaks. Each run is saved to
`eval-results/` (git-ignored), and `pnpm eval --from <file>` re-grades a saved run without calling
a model.

### The eval in CI: record and replay

CI has no API key, so it can't call Gemini. Instead it replays one recorded run through the real
pipeline:

```
pnpm eval --record   # live run; every model answer and embedding is saved to
                     # packages/agents/recordings/demo-campaign.json (committed)
pnpm eval --replay   # same campaign, answers from the recording: no model, key or network
```

Each model request is keyed by a hash of everything the model would see (system prompt,
messages, schema, tools, settings), so parallel researchers can ask in any order. Only the model
is replayed: the MCP tools, grounding checks, scoring, the compliance agent, routing, Postgres
retrieval and the grader all run for real. So a pull request that breaks any of them fails the
`eval` job. A pull request that changes a prompt makes the replay miss ("no recorded answer"),
and the fix is `pnpm eval --record` with a key.

## Commands

Run from the repo root:

| Command              | What it does                              |
| -------------------- | ----------------------------------------- |
| `pnpm install`       | Install all workspace dependencies        |
| `pnpm dev`           | Start the Next.js dev server on port 3000 |
| `pnpm build`         | Production build of every app             |
| `pnpm lint`          | ESLint                                    |
| `pnpm typecheck`     | Route type generation + `tsc --noEmit`    |
| `pnpm test`          | Unit tests (Vitest, no network or keys)   |
| `pnpm icp:parse`     | Parse a request into an ICP with a model  |
| `pnpm research`      | Research one company with the agent       |
| `pnpm campaign`      | Run a whole campaign: request to emails   |
| `pnpm eval`          | Run and grade the demo campaign           |
| `pnpm eval --record` | ...and record the model's answers         |
| `pnpm eval --replay` | Re-run it on the recording, no model      |
| `pnpm rag index`     | Index the case studies for search         |
| `pnpm rag search`    | Show what each search stage returns       |
| `pnpm rag eval`      | Compare keyword, vector, hybrid, rerank   |
| `pnpm llm:models`    | List Gemini models your key can use       |
| `pnpm mcp:inspect`   | Open the MCP Inspector on the MCP server  |
| `pnpm format`        | Format with Prettier                      |
| `pnpm format:check`  | Check formatting (runs in CI)             |

CI (`.github/workflows/ci.yml`) runs format check, lint, typecheck, tests and build on every push
to `main` and on pull requests, plus the replayed eval against a Postgres service container.
Tests use a scripted fake provider and the eval uses the recording, so CI needs no API keys.

## Hosted demo: Vercel + Neon in replay mode

The hosted copy runs with `LLM_MODE=replay`: it answers from the recorded run of the example
request (the same recording CI uses), so there's no API key on the server, no free-tier quota to
burn, and every visitor sees the same agents at work. Everything except the model runs for real:
the MCP tools, the A2A compliance agent, grounding, scoring, retrieval on Neon's pgvector, the
LangGraph checkpointer and the human review.

| Locally (live)                     | Hosted (replay)                                                                       |
| ---------------------------------- | ------------------------------------------------------------------------------------- |
| Any request, Gemini or Ollama      | The example request only (others get a clear 400), the injection drill always on      |
| Emails go to Mailpit               | Emails go to the `outbox_messages` table, read at `/outbox`                           |
| Learns preferences from edits      | Memory off: the learner needs a live model, and a preference would change the prompts |
| Runs take 3 to 4 min (rate limits) | About 1.5 min: each answer waits as long as the model took (`REPLAY_SPEED` to change) |

To try replay mode locally, add `LLM_MODE=replay` to the root `.env` and run `pnpm dev`
(restart it after changing the variable). It uses your local Postgres; the hosted copy uses Neon.

### Deploying

1. **Neon:** create a project (Postgres 17, AWS us-east-1, next to Vercel's `iad1`) and run
   `pnpm db:migrate` with its direct (unpooled) connection string.
2. **Vercel:** import the GitHub repo and set **Root Directory** to `apps/web`.
   `apps/web/vercel.json` installs pnpm 12 (the repo's version) and `engines` pins Node 24.
3. **Environment variables** (Production and Preview):

   | Variable                | Value                                                   |
   | ----------------------- | ------------------------------------------------------- |
   | `DATABASE_URL`          | Neon's pooled connection string (`-pooler` in the host) |
   | `DATABASE_URL_UNPOOLED` | Neon's direct connection string, for migrations         |
   | `LLM_MODE`              | `replay`                                                |

   No `GEMINI_API_KEY`: the hosted app never calls a model. `LLM_MODE` is read at build time
   too (the campaign page shows a "hosted demo" note), so redeploy after changing it.

4. Each push to `main` deploys to production; pull requests get preview deployments.
