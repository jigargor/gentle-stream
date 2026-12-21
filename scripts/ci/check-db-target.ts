import { config } from "dotenv";
import { checkDbTestTarget, parseSupabaseProjectRef } from "../../lib/env-target";

config({ path: ".env.local" });

const { isAllowed, errors } = checkDbTestTarget(process.env);
if (!isAllowed) {
  console.error("[db-target] Refusing to run database integration checks:");
  for (const error of errors) console.error(`- ${error}`);
  process.exit(1);
}

const projectRef = parseSupabaseProjectRef(process.env.NEXT_PUBLIC_SUPABASE_URL);
console.log(`[db-target] OK: ${process.env.APP_ENV} project ${projectRef}.`);
