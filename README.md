# SignalPulse

Account research and outreach copilot. Give it an ideal customer profile and it finds matching
companies, verifies every buying signal against its source, drafts grounded outreach, and waits
for a human to approve it before anything leaves the system.

> Status: week 1, step 1 (repo skeleton).

## Repo layout

```
apps/
  web/          Next.js app (UI and API routes)
packages/
  db/           Drizzle schema and client (step 2)
  llm/          Provider-agnostic LLM layer: Gemini, Ollama (step 4)
```

Workspace packages export TypeScript source directly; Turbopack compiles them inside the Next.js
build, so there is no separate package build step.

## Requirements

- Node 24 (see `.nvmrc`)
- pnpm 12 (`npm install -g pnpm`)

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
