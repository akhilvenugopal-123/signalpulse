# SignalPulse

Account research and outreach copilot. Give it an ideal customer profile and it finds matching
companies, verifies every buying signal against its source, drafts grounded outreach, and waits
for a human to approve it before anything leaves the system.

> Status: week 1, step 2 (database schema).

## Repo layout

```
apps/
  web/          Next.js app (UI and API routes)
packages/
  db/           Drizzle schema, migrations and client (Postgres + pgvector)
  llm/          Provider-agnostic LLM layer: Gemini, Ollama (step 4)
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

## Commands

Run from the repo root:

| Command             | What it does                              |
| ------------------- | ----------------------------------------- |
| `pnpm install`      | Install all workspace dependencies        |
| `pnpm dev`          | Start the Next.js dev server on port 3000 |
| `pnpm build`        | Production build of every app             |
| `pnpm lint`         | ESLint                                    |
| `pnpm typecheck`    | Route type generation + `tsc --noEmit`    |
| `pnpm format`       | Format with Prettier                      |
| `pnpm format:check` | Check formatting (runs in CI)             |

CI (`.github/workflows/ci.yml`) runs format check, lint, typecheck and build on every push to
`main` and on pull requests.

## Deploying to Vercel

Import the GitHub repo in Vercel and set **Root Directory** to `apps/web`. Vercel detects pnpm
and Turborepo automatically.
