export const APP_ENVIRONMENTS = ["development", "preview", "production", "test"] as const;

export type AppEnvironment = (typeof APP_ENVIRONMENTS)[number];

export interface DbTargetCheckResult {
  isAllowed: boolean;
  errors: string[];
}

type EnvInput = Record<string, string | undefined>;

const SUPABASE_HOST_PATTERN = /^([a-z0-9-]+)\.supabase\.(co|in)$/;
const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "0.0.0.0"]);

/** Project ref from a hosted Supabase URL, `local` for a local stack, otherwise null. */
export function parseSupabaseProjectRef(url: string | undefined): string | null {
  if (!url) return null;
  try {
    const { hostname } = new URL(url.trim());
    if (LOCAL_HOSTS.has(hostname)) return "local";
    return SUPABASE_HOST_PATTERN.exec(hostname)?.[1] ?? null;
  } catch {
    return null;
  }
}

function readTrimmed(env: EnvInput, key: string): string {
  return env[key]?.trim() ?? "";
}

/** Mismatch between the declared project ref and the URL; empty when either is unset. */
export function findProjectRefMismatch(env: EnvInput): string | null {
  const expectedRef = readTrimmed(env, "SUPABASE_PROJECT_REF");
  const url = readTrimmed(env, "NEXT_PUBLIC_SUPABASE_URL");
  if (!expectedRef || !url) return null;
  const actualRef = parseSupabaseProjectRef(url);
  if (actualRef === expectedRef) return null;
  return `NEXT_PUBLIC_SUPABASE_URL points at project "${actualRef ?? "unknown"}" but SUPABASE_PROJECT_REF is "${expectedRef}".`;
}

/**
 * Fails closed: database-writing tests may only run against an explicitly declared,
 * non-production Supabase project.
 */
export function checkDbTestTarget(env: EnvInput): DbTargetCheckResult {
  const errors: string[] = [];
  const appEnv = readTrimmed(env, "APP_ENV");
  const expectedRef = readTrimmed(env, "SUPABASE_PROJECT_REF");
  const productionRef = readTrimmed(env, "SUPABASE_PRODUCTION_PROJECT_REF");
  const actualRef = parseSupabaseProjectRef(readTrimmed(env, "NEXT_PUBLIC_SUPABASE_URL"));

  if (!appEnv) errors.push("APP_ENV is not set.");
  else if (!(APP_ENVIRONMENTS as readonly string[]).includes(appEnv))
    errors.push(`APP_ENV "${appEnv}" is not one of ${APP_ENVIRONMENTS.join(", ")}.`);
  else if (appEnv === "production") errors.push("APP_ENV is production.");

  if (!expectedRef) errors.push("SUPABASE_PROJECT_REF is not set.");
  if (!productionRef) errors.push("SUPABASE_PRODUCTION_PROJECT_REF is not set.");
  if (!actualRef) errors.push("NEXT_PUBLIC_SUPABASE_URL is missing or not a Supabase project URL.");

  const mismatch = findProjectRefMismatch(env);
  if (mismatch) errors.push(mismatch);

  if (actualRef && productionRef && actualRef === productionRef)
    errors.push("NEXT_PUBLIC_SUPABASE_URL points at the production project.");
  if (expectedRef && productionRef && expectedRef === productionRef)
    errors.push("SUPABASE_PROJECT_REF is the production project.");

  return { isAllowed: errors.length === 0, errors };
}

export function assertDbTestTarget(env: EnvInput = process.env): void {
  const { isAllowed, errors } = checkDbTestTarget(env);
  if (isAllowed) return;
  throw new Error(
    `Refusing to run database tests against this Supabase target:\n- ${errors.join("\n- ")}`
  );
}
