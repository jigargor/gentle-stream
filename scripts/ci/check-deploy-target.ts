/**
 * Validates the Supabase target in a `vercel pull` env file before building.
 *
 *   tsx scripts/ci/check-deploy-target.ts .vercel/.env.production.local production
 *   tsx scripts/ci/check-deploy-target.ts .vercel/.env.preview.local preview
 *
 * SUPABASE_PRODUCTION_PROJECT_REF may come from the env file or the CI environment.
 * Previews fail closed; production fails on any mismatch and warns while the
 * production ref is not yet configured.
 */
import { existsSync, readFileSync } from "node:fs";
import { parse } from "dotenv";
import {
  checkDbTestTarget,
  findProjectRefMismatch,
  parseSupabaseProjectRef,
} from "../../lib/env-target";

const [envFile, tier] = process.argv.slice(2);
if (!envFile || (tier !== "production" && tier !== "preview")) {
  console.error("Usage: check-deploy-target.ts <env-file> <production|preview>");
  process.exit(2);
}
if (!existsSync(envFile)) {
  console.error(`[deploy-target] ${envFile} not found; run vercel pull first.`);
  process.exit(1);
}

const pulled = parse(readFileSync(envFile, "utf8"));
const env: Record<string, string | undefined> = {
  ...pulled,
  SUPABASE_PRODUCTION_PROJECT_REF:
    pulled.SUPABASE_PRODUCTION_PROJECT_REF || process.env.SUPABASE_PRODUCTION_PROJECT_REF,
};
const actualRef = parseSupabaseProjectRef(env.NEXT_PUBLIC_SUPABASE_URL);

function fail(errors: string[]): never {
  console.error(`[deploy-target] Refusing ${tier} deployment:`);
  for (const error of errors) console.error(`- ${error}`);
  process.exit(1);
}

if (tier === "preview") {
  const { isAllowed, errors } = checkDbTestTarget(env);
  if (!isAllowed) fail(errors);
  console.log(`[deploy-target] Preview uses ${env.APP_ENV} project ${actualRef}.`);
  process.exit(0);
}

const errors: string[] = [];
const mismatch = findProjectRefMismatch(env);
if (mismatch) errors.push(mismatch);
if (env.APP_ENV && env.APP_ENV !== "production")
  errors.push(`APP_ENV is "${env.APP_ENV}", expected production.`);
const productionRef = env.SUPABASE_PRODUCTION_PROJECT_REF;
if (productionRef && actualRef !== productionRef)
  errors.push(`NEXT_PUBLIC_SUPABASE_URL points at "${actualRef ?? "unknown"}", not the production project.`);
if (errors.length > 0) fail(errors);

if (!productionRef) {
  console.log(
    "::warning title=Production Supabase target unverified::Set SUPABASE_PRODUCTION_PROJECT_REF (GitHub Production variable or Vercel env) to verify the production project."
  );
}
console.log(`[deploy-target] Production uses project ${actualRef ?? "unknown"}.`);
