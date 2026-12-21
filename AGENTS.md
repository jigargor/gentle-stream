# AGENTS.md

## Cursor Cloud specific instructions

### Overview

Gentle Stream currently runs as a root Next.js 16 (App Router) app. The `packages/*` workspace modules are active shared libraries, and `apps/*` is reserved for the planned future split (web/mobile) documented under `docs/mobile-*`. No Docker; run commands from workspace root.

### Node version

The project targets **Node.js 24** (`engines.node` is `>=24`). **`.nvmrc`** and **`.node-version`** both pin `24` for nvm, fnm, asdf, and similar tools. **GitHub Actions** uses `node-version: "24"` with `actions/setup-node`. Run `nvm use` (or your version manager’s equivalent) before installs.

**npm / lockfile:** `package.json` pins `npm@11.6.1` via `packageManager`. Use Corepack (`corepack enable`) so your npm matches CI; installing with a different **major** npm can rewrite `package-lock.json` in ways that make `npm ci` fail on GitHub (missing nested packages such as `@emnapi/*`). If that happens, run `npx npm@11.6.1 install` at the repo root and commit the updated lockfile.

### Key commands

| Task | Command |
|------|---------|
| Install deps | `npm install` |
| Dev server | `npm run dev` (or `npm run dev-light` to skip live ingest) |
| Lint | `npm run lint` |
| Unit tests | `npm test` (vitest, no DB needed) |
| Build | `npm run build` |
| Type check | `npx tsc --noEmit` |

See `package.json` `scripts` section for the full list.

### Environment for local dev

Copy `.env.example` to `.env.local`. For auth-free local development:

```
AUTH_DISABLED=1
DEV_USER_ID=dev-local
DEV_LIGHT=1
```

Supabase keys can be placeholders when auth is disabled — the feed will show "Could not load stories" (expected without a real DB), but the dev server, game API endpoints, and all unit tests work fine.

### CI matrix

- **PR fast checks** (`ci-reusable.yml` → `npm run ci:fast`): typecheck, lint, production build, unit/component tests, high-severity `npm audit --omit=dev`.
- **PR smoke browser job** (`ci-reusable.yml` → `smoke-browser`): Storybook critical stories + Playwright mock/app smoke (Chromium cached separately so fast checks stay under 25m).
- **Post-merge integration** (`ci:integration` job): script-based DB tests when Supabase secrets are available; not required on fork PRs.
- **Cross-browser E2E** runs on `develop` via `e2e-cross-browser.yml`, not every PR.
- **Rate limits** default to Postgres (`consume_rate_limit` RPC); set `RATE_LIMIT_USE_MEMORY=1` only for local debugging.

### Tests

- **Unit tests** (`npm test` / `npm run test:unit`): Vitest config at `vitest.unit.config.ts`. Runs tests in `tests/unit/` and `tests/routes/`. No database or API keys needed — test setup in `tests/setup.ts` provides placeholder env vars.
- **Integration tests** (`npm run test:integration`): Config at `vitest.integration.config.ts`. Requires real Supabase credentials.
- **Script-based tests** (e.g. `npx tsx scripts/test-citations.ts`): Standalone scripts; some need a real DB.

### Caveats

- The `npm run build` command succeeds with placeholder Supabase env vars — the app validates `NEXT_PUBLIC_SUPABASE_URL` as a URL, so use a URL-shaped placeholder like `https://placeholder.supabase.co`.
- Game API endpoints (`/api/game/sudoku`, `/api/game/word-search`, `/api/game/killer-sudoku`, `/api/game/nonogram`, `/api/game/crossword`, `/api/game/connections`) work without a database — they generate puzzles on the fly.
- Turnstile must be explicitly disabled (`NEXT_PUBLIC_TURNSTILE_ENABLED=0`, `TURNSTILE_ENABLED=0`) or real keys provided; otherwise the login page may block.

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->
