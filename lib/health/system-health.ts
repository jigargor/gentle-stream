import { db } from "@/lib/db/client";
import { MIN_WORD_POOL_TOTAL } from "@/lib/db/gameWordPool";

export const HEALTH_STATUSES = ["ok", "warn", "fail"] as const;
export type HealthStatus = (typeof HEALTH_STATUSES)[number];

export interface HealthCheckResult {
  name: string;
  status: HealthStatus;
  summary: string;
  details: Record<string, unknown>;
}

export interface SystemHealthReport {
  status: HealthStatus;
  checkedAt: string;
  durationMs: number;
  checks: HealthCheckResult[];
}

export interface SystemHealthOptions {
  shouldProbeLlm?: boolean;
  now?: Date;
}

export const HEALTH_THRESHOLDS = {
  ingestWarnHours: 2,
  ingestFailHours: 6,
  catalogWarnHours: 24,
  catalogFailHours: 72,
  untaggedWarnHours: 1,
  untaggedFailHours: 6,
  pendingReviewWarnHours: 24,
  translationWarnHours: 3,
  llmWindowHours: 24,
  llmWarnFailureRate: 0.2,
  rssFailingAfter: 3,
  crosswordPoolMin: 10,
  connectionsPoolMin: 24,
  wordPoolMin: MIN_WORD_POOL_TOTAL,
} as const;

const LLM_PROBE_TIMEOUT_MS = 5000;

export async function getSystemHealth(
  options: SystemHealthOptions = {}
): Promise<SystemHealthReport> {
  const now = options.now ?? new Date();
  const startedAt = Date.now();
  const checks = await Promise.all([
    runCheck("database", () => checkDatabase()),
    runCheck("ingest", () => checkIngest(now)),
    runCheck("tagger", () => checkTagger(now)),
    runCheck("moderation", () => checkModeration(now)),
    runCheck("translation", () => checkTranslation(now)),
    runCheck("rss_feeds", () => checkRssFeeds()),
    runCheck("llm", () => checkLlm(now, options.shouldProbeLlm ?? false)),
    runCheck("game_pools", () => checkGamePools()),
  ]);
  return {
    status: worstStatus(checks.map((check) => check.status)),
    checkedAt: now.toISOString(),
    durationMs: Date.now() - startedAt,
    checks,
  };
}

async function checkDatabase(): Promise<Omit<HealthCheckResult, "name">> {
  const startedAt = Date.now();
  const { count, error } = await db
    .from("articles")
    .select("id", { count: "exact", head: true })
    .is("deleted_at", null);
  if (error) throw new Error(error.message);
  const latencyMs = Date.now() - startedAt;
  return {
    status: "ok",
    summary: `${count ?? 0} live articles (${latencyMs} ms)`,
    details: { liveArticles: count ?? 0, latencyMs },
  };
}

async function checkIngest(now: Date): Promise<Omit<HealthCheckResult, "name">> {
  const [{ data: runs, error: runsError }, { data: newest, error: newestError }] =
    await Promise.all([
      db
        .from("cron_ingest_runs")
        .select("started_at,ok,total_inserted,total_failed,error_summary")
        .order("started_at", { ascending: false })
        .limit(5),
      db
        .from("articles")
        .select("fetched_at")
        .eq("source", "ingest")
        .is("deleted_at", null)
        .order("fetched_at", { ascending: false })
        .limit(1),
    ]);
  if (runsError) throw new Error(runsError.message);
  if (newestError) throw new Error(newestError.message);
  return evaluateIngest({
    recentRuns: (runs ?? []).map((run) => ({
      startedAt: run.started_at as string,
      isOk: Boolean(run.ok),
      inserted: Number(run.total_inserted ?? 0),
      failed: Number(run.total_failed ?? 0),
      errorSummary: (run.error_summary as string | null) ?? null,
    })),
    newestArticleAt: (newest?.[0]?.fetched_at as string | undefined) ?? null,
    now,
  });
}

async function checkTagger(now: Date): Promise<Omit<HealthCheckResult, "name">> {
  const [{ count, error }, { data: oldest, error: oldestError }] = await Promise.all([
    db
      .from("articles")
      .select("id", { count: "exact", head: true })
      .eq("tagged", false)
      .is("deleted_at", null),
    db
      .from("articles")
      .select("fetched_at")
      .eq("tagged", false)
      .is("deleted_at", null)
      .order("fetched_at", { ascending: true })
      .limit(1),
  ]);
  if (error) throw new Error(error.message);
  if (oldestError) throw new Error(oldestError.message);
  return evaluateBacklog({
    label: "untagged",
    backlog: count ?? 0,
    oldestAt: (oldest?.[0]?.fetched_at as string | undefined) ?? null,
    warnHours: HEALTH_THRESHOLDS.untaggedWarnHours,
    failHours: HEALTH_THRESHOLDS.untaggedFailHours,
    now,
  });
}

async function checkModeration(now: Date): Promise<Omit<HealthCheckResult, "name">> {
  const [pending, flagged, oldest] = await Promise.all([
    db
      .from("articles")
      .select("id", { count: "exact", head: true })
      .eq("moderation_status", "pending")
      .is("deleted_at", null),
    db
      .from("articles")
      .select("id", { count: "exact", head: true })
      .eq("moderation_status", "flagged")
      .is("deleted_at", null),
    db
      .from("articles")
      .select("fetched_at")
      .eq("moderation_status", "pending")
      .is("deleted_at", null)
      .order("fetched_at", { ascending: true })
      .limit(1),
  ]);
  const error = pending.error ?? flagged.error ?? oldest.error;
  if (error) throw new Error(error.message);
  const result = evaluateBacklog({
    label: "pending review",
    backlog: pending.count ?? 0,
    oldestAt: (oldest.data?.[0]?.fetched_at as string | undefined) ?? null,
    warnHours: HEALTH_THRESHOLDS.pendingReviewWarnHours,
    now,
  });
  return {
    ...result,
    summary: `${result.summary}; ${flagged.count ?? 0} flagged`,
    details: { ...result.details, flagged: flagged.count ?? 0 },
  };
}

async function checkTranslation(now: Date): Promise<Omit<HealthCheckResult, "name">> {
  const [{ count, error }, { data: oldest, error: oldestError }] = await Promise.all([
    db
      .from("articles")
      .select("id", { count: "exact", head: true })
      .eq("source", "ingest")
      .eq("content_kind", "news")
      .is("deleted_at", null)
      .is("translated_at", null),
    db
      .from("articles")
      .select("fetched_at")
      .eq("source", "ingest")
      .eq("content_kind", "news")
      .is("deleted_at", null)
      .is("translated_at", null)
      .order("fetched_at", { ascending: true })
      .limit(1),
  ]);
  if (error) throw new Error(error.message);
  if (oldestError) throw new Error(oldestError.message);
  return evaluateBacklog({
    label: "awaiting translation check",
    backlog: count ?? 0,
    oldestAt: (oldest?.[0]?.fetched_at as string | undefined) ?? null,
    warnHours: HEALTH_THRESHOLDS.translationWarnHours,
    now,
  });
}

async function checkRssFeeds(): Promise<Omit<HealthCheckResult, "name">> {
  const { data, error } = await db
    .from("rss_feeds")
    .select("label,feed_url,consecutive_failures,last_success_at,last_error")
    .eq("is_enabled", true);
  if (error) throw new Error(error.message);
  const feeds = data ?? [];
  const failing = feeds.filter(
    (feed) => Number(feed.consecutive_failures ?? 0) >= HEALTH_THRESHOLDS.rssFailingAfter
  );
  const status: HealthStatus =
    feeds.length === 0 || failing.length === feeds.length
      ? "fail"
      : failing.length > 0
        ? "warn"
        : "ok";
  return {
    status,
    summary: `${feeds.length - failing.length}/${feeds.length} enabled feeds healthy`,
    details: {
      enabled: feeds.length,
      failing: failing.slice(0, 10).map((feed) => ({
        label: feed.label || feed.feed_url,
        consecutiveFailures: feed.consecutive_failures,
        lastSuccessAt: feed.last_success_at,
        lastError: truncate(feed.last_error as string | null),
      })),
    },
  };
}

async function checkLlm(
  now: Date,
  shouldProbe: boolean
): Promise<Omit<HealthCheckResult, "name">> {
  const sinceIso = new Date(
    now.getTime() - HEALTH_THRESHOLDS.llmWindowHours * 3_600_000
  ).toISOString();
  const { data, error } = await db
    .from("llm_provider_calls")
    .select("provider,success,http_status,error_code,created_at")
    .gte("created_at", sinceIso)
    .order("created_at", { ascending: false })
    .limit(1000);
  if (error) throw new Error(error.message);
  const configuredProviders = (
    [
      ["anthropic", process.env.ANTHROPIC_API_KEY],
      ["openai", process.env.OPENAI_API_KEY],
      ["gemini", process.env.GEMINI_API_KEY],
    ] as const
  )
    .filter(([, key]) => Boolean(key?.trim()))
    .map(([provider]) => provider);
  const probe = shouldProbe ? await probeAnthropicKey() : null;
  return evaluateLlm({
    calls: (data ?? []).map((call) => ({
      provider: call.provider as string,
      isSuccess: Boolean(call.success),
      httpStatus: (call.http_status as number | null) ?? null,
      errorCode: (call.error_code as string | null) ?? null,
    })),
    configuredProviders,
    probe,
  });
}

async function checkGamePools(): Promise<Omit<HealthCheckResult, "name">> {
  const [crossword, connections, wordPool] = await Promise.all([
    db.from("games").select("id", { count: "exact", head: true }).eq("type", "crossword"),
    db.from("games").select("id", { count: "exact", head: true }).eq("type", "connections"),
    db
      .from("game_word_pool")
      .select("word", { count: "exact", head: true })
      .eq("game_type", "word_search"),
  ]);
  const error = crossword.error ?? connections.error ?? wordPool.error;
  if (error) throw new Error(error.message);
  const pools = {
    crossword: { size: crossword.count ?? 0, min: HEALTH_THRESHOLDS.crosswordPoolMin },
    connections: { size: connections.count ?? 0, min: HEALTH_THRESHOLDS.connectionsPoolMin },
    wordSearch: { size: wordPool.count ?? 0, min: HEALTH_THRESHOLDS.wordPoolMin },
  };
  const lowPools = Object.entries(pools)
    .filter(([, pool]) => pool.size < pool.min)
    .map(([name]) => name);
  return {
    status: lowPools.length > 0 ? "warn" : "ok",
    summary:
      lowPools.length > 0
        ? `Low pools: ${lowPools.join(", ")}`
        : `crossword ${pools.crossword.size}, connections ${pools.connections.size}, word search ${pools.wordSearch.size}`,
    details: pools,
  };
}

async function probeAnthropicKey(): Promise<LlmProbe> {
  const apiKey = process.env.ANTHROPIC_API_KEY?.trim();
  if (!apiKey) return { isOk: false, message: "ANTHROPIC_API_KEY is not set" };
  try {
    const response = await fetch("https://api.anthropic.com/v1/models?limit=1", {
      headers: { "x-api-key": apiKey, "anthropic-version": "2023-06-01" },
      signal: AbortSignal.timeout(LLM_PROBE_TIMEOUT_MS),
      cache: "no-store",
    });
    return response.ok
      ? { isOk: true, message: "Anthropic key accepted" }
      : { isOk: false, message: `Anthropic responded ${response.status}` };
  } catch (error) {
    return {
      isOk: false,
      message: `Anthropic probe failed: ${error instanceof Error ? error.message : "unknown"}`,
    };
  }
}

async function runCheck(
  name: string,
  check: () => Promise<Omit<HealthCheckResult, "name">>
): Promise<HealthCheckResult> {
  try {
    return { name, ...(await check()) };
  } catch (error) {
    return {
      name,
      status: "fail",
      summary: truncate(error instanceof Error ? error.message : "Check failed") ?? "Check failed",
      details: {},
    };
  }
}

export function evaluateIngest(input: {
  recentRuns: IngestRunSample[];
  newestArticleAt: string | null;
  now: Date;
}): Omit<HealthCheckResult, "name"> {
  const latest = input.recentRuns[0];
  const lastRunHours = hoursSince(latest?.startedAt ?? null, input.now);
  const catalogHours = hoursSince(input.newestArticleAt, input.now);
  const isAllRecentFailed =
    input.recentRuns.length >= 3 && input.recentRuns.slice(0, 3).every((run) => !run.isOk);
  const alerts: string[] = [];
  let status: HealthStatus = "ok";

  if (lastRunHours === null || lastRunHours > HEALTH_THRESHOLDS.ingestFailHours) {
    status = "fail";
    alerts.push(lastRunHours === null ? "no ingest runs recorded" : `last run ${formatHours(lastRunHours)} ago`);
  } else if (lastRunHours > HEALTH_THRESHOLDS.ingestWarnHours) {
    status = "warn";
    alerts.push(`last run ${formatHours(lastRunHours)} ago`);
  }
  if (isAllRecentFailed) {
    status = "fail";
    alerts.push("last 3 runs failed");
  } else if (latest && !latest.isOk) {
    status = worstStatus([status, "warn"]);
    alerts.push("latest run failed");
  }
  if (catalogHours === null || catalogHours > HEALTH_THRESHOLDS.catalogFailHours) {
    status = "fail";
    alerts.push(catalogHours === null ? "no ingested articles" : `newest article ${formatHours(catalogHours)} old`);
  } else if (catalogHours > HEALTH_THRESHOLDS.catalogWarnHours) {
    status = worstStatus([status, "warn"]);
    alerts.push(`newest article ${formatHours(catalogHours)} old`);
  }

  return {
    status,
    summary:
      alerts.length > 0
        ? alerts.join("; ")
        : `last run ${formatHours(lastRunHours ?? 0)} ago, newest article ${formatHours(catalogHours ?? 0)} old`,
    details: {
      lastRunAt: latest?.startedAt ?? null,
      lastRunOk: latest?.isOk ?? null,
      lastRunInserted: latest?.inserted ?? null,
      lastRunError: truncate(latest?.errorSummary ?? null),
      recentInserted: input.recentRuns.reduce((sum, run) => sum + run.inserted, 0),
      recentRuns: input.recentRuns.length,
      newestArticleAt: input.newestArticleAt,
    },
  };
}

export function evaluateBacklog(input: {
  label: string;
  backlog: number;
  oldestAt: string | null;
  warnHours: number;
  failHours?: number;
  now: Date;
}): Omit<HealthCheckResult, "name"> {
  const oldestHours = hoursSince(input.oldestAt, input.now);
  const status: HealthStatus =
    input.backlog === 0 || oldestHours === null
      ? "ok"
      : input.failHours !== undefined && oldestHours > input.failHours
        ? "fail"
        : oldestHours > input.warnHours
          ? "warn"
          : "ok";
  return {
    status,
    summary:
      input.backlog === 0
        ? `0 ${input.label}`
        : `${input.backlog} ${input.label}, oldest ${formatHours(oldestHours ?? 0)}`,
    details: { backlog: input.backlog, oldestAt: input.oldestAt },
  };
}

export function evaluateLlm(input: {
  calls: LlmCallSample[];
  configuredProviders: string[];
  probe: LlmProbe | null;
}): Omit<HealthCheckResult, "name"> {
  const total = input.calls.length;
  const failures = input.calls.filter((call) => !call.isSuccess);
  const failureRate = total === 0 ? 0 : failures.length / total;
  const authFailures = failures.filter(
    (call) => call.httpStatus === 401 || call.httpStatus === 403
  ).length;
  const rateLimited = failures.filter((call) => call.httpStatus === 429).length;
  const alerts: string[] = [];
  let status: HealthStatus = "ok";

  if (input.configuredProviders.length === 0) {
    status = "fail";
    alerts.push("no LLM API key configured");
  }
  if (total > 0 && failures.length === total) {
    status = "fail";
    alerts.push(`all ${total} calls failed`);
  } else if (failureRate > HEALTH_THRESHOLDS.llmWarnFailureRate) {
    status = worstStatus([status, "warn"]);
    alerts.push(`${Math.round(failureRate * 100)}% of calls failed`);
  }
  if (authFailures > 0) {
    status = "fail";
    alerts.push(`${authFailures} auth failures (check the API key)`);
  }
  if (input.probe && !input.probe.isOk) {
    status = "fail";
    alerts.push(input.probe.message);
  }

  return {
    status,
    summary:
      alerts.length > 0
        ? alerts.join("; ")
        : `${total} calls in ${HEALTH_THRESHOLDS.llmWindowHours}h, ${failures.length} failed`,
    details: {
      configuredProviders: input.configuredProviders,
      calls: total,
      failures: failures.length,
      authFailures,
      rateLimited,
      probe: input.probe,
    },
  };
}

export function worstStatus(statuses: HealthStatus[]): HealthStatus {
  if (statuses.includes("fail")) return "fail";
  if (statuses.includes("warn")) return "warn";
  return "ok";
}

function hoursSince(iso: string | null, now: Date): number | null {
  if (!iso) return null;
  const time = Date.parse(iso);
  return Number.isNaN(time) ? null : Math.max(0, (now.getTime() - time) / 3_600_000);
}

function formatHours(hours: number): string {
  return hours < 1 ? `${Math.round(hours * 60)}m` : `${hours.toFixed(1)}h`;
}

function truncate(value: string | null, max = 200): string | null {
  if (!value) return null;
  return value.length > max ? `${value.slice(0, max)}…` : value;
}

interface IngestRunSample {
  startedAt: string;
  isOk: boolean;
  inserted: number;
  failed: number;
  errorSummary: string | null;
}

interface LlmCallSample {
  provider: string;
  isSuccess: boolean;
  httpStatus: number | null;
  errorCode: string | null;
}

interface LlmProbe {
  isOk: boolean;
  message: string;
}
