# SignalPulse

Account research and outreach copilot. Give it an ideal customer profile and it finds matching
companies, verifies every buying signal against its source, drafts grounded outreach, and waits
for a human to approve it before anything leaves the system.

> Status: week 1, step 3 (sandbox internet).

## Repo layout

```
apps/
  web/          Next.js app (UI and API routes)
packages/
  db/           Drizzle schema, migrations and client (Postgres + pgvector)
  llm/          Provider-agnostic LLM layer: Gemini, Ollama (step 4)
  sandbox/      Fictional internet (company sites, news, job board) + answer keys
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

## Commands

Run from the repo root:

| Command             | What it does                              |
| ------------------- | ----------------------------------------- |
| `pnpm install`      | Install all workspace dependencies        |
| `pnpm dev`          | Start the Next.js dev server on port 3000 |
| `pnpm build`        | Production build of every app             |
| `pnpm lint`         | ESLint                                    |
| `pnpm typecheck`    | Route type generation + `tsc --noEmit`    |
| `pnpm test`         | Unit tests (Vitest)                       |
| `pnpm format`       | Format with Prettier                      |
| `pnpm format:check` | Check formatting (runs in CI)             |

CI (`.github/workflows/ci.yml`) runs format check, lint, typecheck and build on every push to
`main` and on pull requests.

## Deploying to Vercel

Import the GitHub repo in Vercel and set **Root Directory** to `apps/web`. Vercel detects pnpm
and Turborepo automatically.
