import { describe, expect, it } from "vitest";
import {
  evaluateBacklog,
  evaluateIngest,
  evaluateLlm,
  worstStatus,
} from "@/lib/health/system-health";

const NOW = new Date("2026-12-21T12:00:00Z");

function hoursAgo(hours: number): string {
  return new Date(NOW.getTime() - hours * 3_600_000).toISOString();
}

function run(hours: number, isOk = true) {
  return { startedAt: hoursAgo(hours), isOk, inserted: 2, failed: 0, errorSummary: null };
}

describe("evaluateIngest", () => {
  it("is ok with a recent successful run and fresh catalog", () => {
    const result = evaluateIngest({ recentRuns: [run(0.4)], newestArticleAt: hoursAgo(3), now: NOW });
    expect(result.status).toBe("ok");
  });

  it("warns when the latest run failed", () => {
    const result = evaluateIngest({
      recentRuns: [run(0.4, false), run(1)],
      newestArticleAt: hoursAgo(3),
      now: NOW,
    });
    expect(result.status).toBe("warn");
    expect(result.summary).toContain("latest run failed");
  });

  it("fails when the scheduler has stopped", () => {
    const result = evaluateIngest({ recentRuns: [run(8)], newestArticleAt: hoursAgo(3), now: NOW });
    expect(result.status).toBe("fail");
  });

  it("fails when the last three runs failed", () => {
    const result = evaluateIngest({
      recentRuns: [run(0.2, false), run(0.7, false), run(1.2, false)],
      newestArticleAt: hoursAgo(3),
      now: NOW,
    });
    expect(result.status).toBe("fail");
  });

  it("fails with no runs at all", () => {
    expect(evaluateIngest({ recentRuns: [], newestArticleAt: null, now: NOW }).status).toBe("fail");
  });
});

describe("evaluateBacklog", () => {
  const base = { label: "untagged", warnHours: 1, failHours: 6, now: NOW };

  it("is ok when empty", () => {
    expect(evaluateBacklog({ ...base, backlog: 0, oldestAt: null }).status).toBe("ok");
  });

  it("warns and fails by oldest item age", () => {
    expect(evaluateBacklog({ ...base, backlog: 3, oldestAt: hoursAgo(0.5) }).status).toBe("ok");
    expect(evaluateBacklog({ ...base, backlog: 3, oldestAt: hoursAgo(2) }).status).toBe("warn");
    expect(evaluateBacklog({ ...base, backlog: 3, oldestAt: hoursAgo(7) }).status).toBe("fail");
  });
});

describe("evaluateLlm", () => {
  const success = { provider: "anthropic", isSuccess: true, httpStatus: 200, errorCode: null };
  const failure = (httpStatus: number) => ({
    provider: "anthropic",
    isSuccess: false,
    httpStatus,
    errorCode: "err",
  });

  it("is ok with mostly successful calls", () => {
    const result = evaluateLlm({
      calls: [success, success, success, success, failure(500)],
      configuredProviders: ["anthropic"],
      probe: null,
    });
    expect(result.status).toBe("ok");
  });

  it("fails without any configured key", () => {
    expect(evaluateLlm({ calls: [], configuredProviders: [], probe: null }).status).toBe("fail");
  });

  it("fails on auth errors and rejected probes", () => {
    expect(
      evaluateLlm({ calls: [success, failure(401)], configuredProviders: ["anthropic"], probe: null })
        .status
    ).toBe("fail");
    expect(
      evaluateLlm({
        calls: [],
        configuredProviders: ["anthropic"],
        probe: { isOk: false, message: "Anthropic responded 401" },
      }).status
    ).toBe("fail");
  });

  it("warns on a high failure rate", () => {
    const result = evaluateLlm({
      calls: [success, success, failure(429), failure(529)],
      configuredProviders: ["anthropic"],
      probe: null,
    });
    expect(result.status).toBe("warn");
  });
});

describe("worstStatus", () => {
  it("picks the most severe status", () => {
    expect(worstStatus(["ok", "warn", "ok"])).toBe("warn");
    expect(worstStatus(["warn", "fail"])).toBe("fail");
    expect(worstStatus([])).toBe("ok");
  });
});
