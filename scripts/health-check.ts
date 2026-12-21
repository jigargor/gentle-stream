/**
 * Prints the read-only system health report from GET /api/cron/health.
 *
 *   npm run health                                # http://localhost:3000
 *   npm run health -- https://your-domain.com     # deployed app
 *   npm run health -- https://your-domain.com --probe-llm
 *   npm run health -- --json
 *
 * Reads CRON_SECRET (and optional HEALTH_BASE_URL) from the environment or .env.local.
 * Exits 1 when any check fails, so it can gate scripts or external monitors.
 */
import { config } from "dotenv";
import type { HealthStatus, SystemHealthReport } from "../lib/health/system-health";

config({ path: ".env.local" });

const STATUS_LABELS: Record<HealthStatus, string> = {
  ok: "OK  ",
  warn: "WARN",
  fail: "FAIL",
};

async function main() {
  const args = process.argv.slice(2);
  const baseUrl = (
    args.find((arg) => !arg.startsWith("--")) ??
    process.env.HEALTH_BASE_URL ??
    "http://localhost:3000"
  ).replace(/\/+$/, "");
  const isJson = args.includes("--json");
  const secret = process.env.CRON_SECRET?.trim();
  if (!secret) {
    console.error("[health] CRON_SECRET is not set (env or .env.local).");
    process.exitCode = 2;
    return;
  }

  const url = new URL("/api/cron/health", baseUrl);
  if (args.includes("--probe-llm")) url.searchParams.set("probe", "llm");

  const response = await fetch(url, {
    headers: { Authorization: `Bearer ${secret}` },
    signal: AbortSignal.timeout(30_000),
  });
  if (response.status === 401) {
    console.error(`[health] 401 from ${url.origin}: CRON_SECRET does not match that deployment.`);
    process.exitCode = 2;
    return;
  }
  const report = (await response.json().catch(() => null)) as SystemHealthReport | null;
  if (!report?.checks) {
    console.error(`[health] Unexpected ${response.status} response from ${url.origin}.`);
    process.exitCode = 2;
    return;
  }

  if (isJson) {
    console.log(JSON.stringify(report, null, 2));
  } else {
    console.log(`System health for ${url.origin}: ${report.status.toUpperCase()} (${report.durationMs} ms)`);
    const width = Math.max(...report.checks.map((check) => check.name.length));
    for (const check of report.checks) {
      console.log(`  ${STATUS_LABELS[check.status]}  ${check.name.padEnd(width)}  ${check.summary}`);
    }
  }
  process.exitCode = report.status === "fail" ? 1 : 0;
}

main().catch((error) => {
  console.error("[health] Request failed:", error instanceof Error ? error.message : error);
  process.exitCode = 2;
});
