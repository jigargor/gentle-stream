import { describe, expect, it } from "vitest";
import {
  assertDbTestTarget,
  checkDbTestTarget,
  findProjectRefMismatch,
  parseSupabaseProjectRef,
} from "@/lib/env-target";
import { parseEnv } from "@/lib/env";

const DEV_REF = "devprojectref0000000";
const PROD_REF = "prodprojectref000000";

function devEnv(overrides: Record<string, string | undefined> = {}) {
  return {
    APP_ENV: "development",
    SUPABASE_PROJECT_REF: DEV_REF,
    SUPABASE_PRODUCTION_PROJECT_REF: PROD_REF,
    NEXT_PUBLIC_SUPABASE_URL: `https://${DEV_REF}.supabase.co`,
    ...overrides,
  };
}

describe("parseSupabaseProjectRef", () => {
  it("reads hosted and local project refs", () => {
    expect(parseSupabaseProjectRef(`https://${DEV_REF}.supabase.co`)).toBe(DEV_REF);
    expect(parseSupabaseProjectRef("http://127.0.0.1:54321")).toBe("local");
    expect(parseSupabaseProjectRef("https://example.com")).toBeNull();
    expect(parseSupabaseProjectRef("not a url")).toBeNull();
    expect(parseSupabaseProjectRef(undefined)).toBeNull();
  });
});

describe("checkDbTestTarget", () => {
  it("allows a declared non-production project", () => {
    expect(checkDbTestTarget(devEnv())).toEqual({ isAllowed: true, errors: [] });
  });

  it("rejects the production project even when declared as the target", () => {
    const result = checkDbTestTarget(
      devEnv({
        SUPABASE_PROJECT_REF: PROD_REF,
        NEXT_PUBLIC_SUPABASE_URL: `https://${PROD_REF}.supabase.co`,
      })
    );
    expect(result.isAllowed).toBe(false);
    expect(result.errors.join(" ")).toMatch(/production project/);
  });

  it("rejects APP_ENV=production", () => {
    expect(checkDbTestTarget(devEnv({ APP_ENV: "production" })).isAllowed).toBe(false);
  });

  it("rejects a URL that does not match the declared ref", () => {
    const result = checkDbTestTarget(
      devEnv({ NEXT_PUBLIC_SUPABASE_URL: `https://${PROD_REF}.supabase.co` })
    );
    expect(result.isAllowed).toBe(false);
    expect(result.errors.some((e) => e.includes("SUPABASE_PROJECT_REF"))).toBe(true);
  });

  it("fails closed when configuration is missing", () => {
    const result = checkDbTestTarget({
      NEXT_PUBLIC_SUPABASE_URL: "https://placeholder.supabase.co",
    });
    expect(result.isAllowed).toBe(false);
    expect(result.errors).toEqual(
      expect.arrayContaining([
        "APP_ENV is not set.",
        "SUPABASE_PROJECT_REF is not set.",
        "SUPABASE_PRODUCTION_PROJECT_REF is not set.",
      ])
    );
    expect(() => assertDbTestTarget({})).toThrow(/Refusing to run database tests/);
  });
});

describe("parseEnv project checks", () => {
  const base = {
    NODE_ENV: "test" as const,
    NEXT_PUBLIC_SUPABASE_ANON_KEY: "anon",
    SUPABASE_SERVICE_ROLE_KEY: "service",
  };

  it("accepts placeholder env without tier configuration", () => {
    expect(() =>
      parseEnv({ ...base, NEXT_PUBLIC_SUPABASE_URL: "https://placeholder.supabase.co" })
    ).not.toThrow();
  });

  it("rejects a non-production tier pointed at production", () => {
    expect(() =>
      parseEnv({
        ...base,
        APP_ENV: "development",
        SUPABASE_PRODUCTION_PROJECT_REF: PROD_REF,
        NEXT_PUBLIC_SUPABASE_URL: `https://${PROD_REF}.supabase.co`,
      })
    ).toThrow(/must not use the production Supabase project/);
  });

  it("rejects a declared ref that does not match the URL", () => {
    expect(() =>
      parseEnv({
        ...base,
        SUPABASE_PROJECT_REF: DEV_REF,
        NEXT_PUBLIC_SUPABASE_URL: `https://${PROD_REF}.supabase.co`,
      })
    ).toThrow(/SUPABASE_PROJECT_REF/);
  });
});

describe("findProjectRefMismatch", () => {
  it("is silent when no ref is declared", () => {
    expect(findProjectRefMismatch({ NEXT_PUBLIC_SUPABASE_URL: "https://x.supabase.co" })).toBeNull();
  });

  it("reports a mismatched ref", () => {
    expect(
      findProjectRefMismatch({
        SUPABASE_PROJECT_REF: DEV_REF,
        NEXT_PUBLIC_SUPABASE_URL: `https://${PROD_REF}.supabase.co`,
      })
    ).toMatch(/SUPABASE_PROJECT_REF/);
  });
});
