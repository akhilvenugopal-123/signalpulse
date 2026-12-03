# SignalPulse

Account research and outreach copilot. Give it an ideal customer profile and it finds matching
companies, verifies every buying signal against its source, drafts grounded outreach, and waits
for a human to approve it before anything leaves the system.

> Status: demo sprint, day 1 of 8 (research agent). Foundations (repo, database, sandbox, LLM
> layer, MCP server) are done.

## Repo layout

```
apps/
  web/            Next.js app (UI and API routes, including the MCP endpoint)
packages/
  agents/         Agents and LLM tasks: ICP parsing, the research agent (LangGraph + MCP), tracing
  db/             Drizzle schema, migrations and client (Postgres + pgvector)
  llm/            Provider-agnostic LLM layer: Gemini and Ollama adapters, structured output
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
graph tables and agent checkpoints.

First-time setup:

```
cp .env.example .env   # local connection string
pnpm db:up             # start Postgres in Docker
pnpm db:migrate        # apply migrations
```

| Command            | What it does                                   |
| ------------------ | ---------------------------------------------- |
| `pnpm db:up`       | Start local Postgres (waits until healthy)     |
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
  read during the run and contains its quote (numbers must match exactly), and SOC 2 status only
  counts from the company's own security or trust page.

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

## Commands

Run from the repo root:

| Command             | What it does                              |
| ------------------- | ----------------------------------------- |
| `pnpm install`      | Install all workspace dependencies        |
| `pnpm dev`          | Start the Next.js dev server on port 3000 |
| `pnpm build`        | Production build of every app             |
| `pnpm lint`         | ESLint                                    |
| `pnpm typecheck`    | Route type generation + `tsc --noEmit`    |
| `pnpm test`         | Unit tests (Vitest, no network or keys)   |
| `pnpm icp:parse`    | Parse a request into an ICP with a model  |
| `pnpm research`     | Research one company with the agent       |
| `pnpm llm:models`   | List Gemini models your key can use       |
| `pnpm mcp:inspect`  | Open the MCP Inspector on the MCP server  |
| `pnpm format`       | Format with Prettier                      |
| `pnpm format:check` | Check formatting (runs in CI)             |

CI (`.github/workflows/ci.yml`) runs format check, lint, typecheck, tests and build on every push
to `main` and on pull requests. Tests use a scripted fake provider, so CI needs no API keys.

## Deploying to Vercel

Import the GitHub repo in Vercel and set **Root Directory** to `apps/web`. Vercel detects pnpm
and Turborepo automatically.
