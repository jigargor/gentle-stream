# Environment Matrix

This matrix clarifies required and optional variables by environment.

Each tier uses its own Supabase project. Development, trusted previews and DB
integration tests share the **development** project (synthetic data only); the
production project is used only by `main` production deployments.

| Tier | `APP_ENV` | Supabase project | Credentials live in |
|------|-----------|------------------|---------------------|
| Local dev | `development` (or unset with placeholders) | development or placeholder | `.env.local` |
| DB integration tests | `development` | development | GitHub environment `Development` |
| Develop preview | `preview` | development | Vercel Preview env + GitHub environment `Preview` |
| Production | `production` | production | Vercel Production env + GitHub environment `Production` |

Target checks (all fail closed when configured):

- `APP_ENV`, `SUPABASE_PROJECT_REF`, `SUPABASE_PRODUCTION_PROJECT_REF` are validated
  by `lib/env.ts`: the declared ref must match `NEXT_PUBLIC_SUPABASE_URL`, non-production
  tiers must not use the production ref, and `APP_ENV=production` must use it.
- DB scripts (`scripts/test-*.ts`, `npm run db:seed-dev`, `npm run db:check-target`)
  refuse to run unless all three are set, `APP_ENV` is not `production`, and the URL is
  not the production project.
- `scripts/ci/check-deploy-target.ts` checks the `vercel pull` env before every preview
  and production build.

Never fall back to production credentials when a development value is missing —
leave the job skipped instead.

## Local development

- Required:
  - `NEXT_PUBLIC_SUPABASE_URL` (URL-shaped placeholder acceptable)
  - `NEXT_PUBLIC_SUPABASE_ANON_KEY` (placeholder acceptable with auth disabled)
  - `SUPABASE_SERVICE_ROLE_KEY` (placeholder acceptable with auth disabled)
- Recommended:
  - `AUTH_DISABLED=1`
  - `DEV_USER_ID=dev-local`
  - `DEV_LIGHT=1`
- Required to run DB scripts against the development project:
  - `APP_ENV=development`
  - `SUPABASE_PROJECT_REF` (development ref)
  - `SUPABASE_PRODUCTION_PROJECT_REF` (production ref, used only for the guard)
- Optional module flags (default off when unset):
  - `NEXT_PUBLIC_FEED_GAP_FILL_ENABLED`
  - `NEXT_PUBLIC_FEED_INLINE_MODULES_ENABLED`
  - `NEXT_PUBLIC_TODO_MODULE_ENABLED`
  - `SPOTIFY_MODULE_ENABLED`
  - `NEXT_PUBLIC_SPOTIFY_MODULE_ENABLED`

## CI

- Required (fast checks):
  - URL-shaped `NEXT_PUBLIC_SUPABASE_URL`
  - Placeholder `NEXT_PUBLIC_SUPABASE_ANON_KEY`
  - Placeholder `SUPABASE_SERVICE_ROLE_KEY`
- DB integration job (GitHub environment `Development`; skipped with a warning if any are missing):
  - Variables: `APP_ENV=development`, `SUPABASE_PROJECT_REF`, `SUPABASE_PRODUCTION_PROJECT_REF`
  - Secrets: `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY` for the **development** project
- Optional:
  - `CRON_SECRET` for cron route tests, if used

## Preview (develop)

- GitHub environment `Preview`: `VERCEL_TOKEN`, `VERCEL_ORG_ID`, `VERCEL_PROJECT_ID`
  secrets and `SUPABASE_PRODUCTION_PROJECT_REF` variable.
- Vercel Preview environment: development Supabase keys, `APP_ENV=preview`,
  `SUPABASE_PROJECT_REF` (development ref). `NEXT_PUBLIC_*` values are inlined at build
  time, so redeploy after changing them.
- Crons do not run on previews (Vercel runs `vercel.json` crons only for production).

## Production

- Required:
  - Real Supabase keys
  - `CRON_SECRET`
  - `APP_ENV=production`, `SUPABASE_PROJECT_REF` and `SUPABASE_PRODUCTION_PROJECT_REF`
    (both the production ref) in the Vercel Production env; also set
    `SUPABASE_PRODUCTION_PROJECT_REF` as a GitHub `Production` variable
- Required if turnstile enabled:
  - `NEXT_PUBLIC_TURNSTILE_ENABLED=1`
  - `NEXT_PUBLIC_TURNSTILE_SITE_KEY`
  - `TURNSTILE_ENABLED=1`
  - `TURNSTILE_SECRET_KEY`
- Telemetry defaults:
  - `NEXT_PUBLIC_ENGAGEMENT_SCROLL_DEPTH_ENABLED`: defaults on when unset
  - `FEED_SEEN_TABLE_READS_ENABLED`: defaults on when unset
- Optional modules are explicit opt-in:
  - Weather/NASA/Spotify/todo/gap-fill/inline behavior should be enabled only when flags and required keys are present.
