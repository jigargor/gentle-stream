import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const isAuthorizedCronRequestMock = vi.fn();
const getSystemHealthMock = vi.fn();

vi.mock("@/lib/cron/verifyRequest", () => ({
  isAuthorizedCronRequest: isAuthorizedCronRequestMock,
}));

vi.mock("@/lib/health/system-health", () => ({
  getSystemHealth: getSystemHealthMock,
}));

function report(status: "ok" | "warn" | "fail") {
  return { status, checkedAt: "2026-12-21T12:00:00.000Z", durationMs: 5, checks: [] };
}

describe("/api/cron/health", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("returns 401 without the cron secret", async () => {
    isAuthorizedCronRequestMock.mockReturnValueOnce(false);
    const { GET } = await import("@/app/api/cron/health/route");
    const response = await GET(new NextRequest("http://localhost/api/cron/health"));
    expect(response.status).toBe(401);
    expect(getSystemHealthMock).not.toHaveBeenCalled();
  });

  it("returns 200 for warn and passes the LLM probe flag", async () => {
    isAuthorizedCronRequestMock.mockReturnValueOnce(true);
    getSystemHealthMock.mockResolvedValueOnce(report("warn"));
    const { GET } = await import("@/app/api/cron/health/route");
    const response = await GET(new NextRequest("http://localhost/api/cron/health?probe=llm"));
    expect(response.status).toBe(200);
    expect(getSystemHealthMock).toHaveBeenCalledWith({ shouldProbeLlm: true });
  });

  it("returns 503 when any check fails", async () => {
    isAuthorizedCronRequestMock.mockReturnValueOnce(true);
    getSystemHealthMock.mockResolvedValueOnce(report("fail"));
    const { GET } = await import("@/app/api/cron/health/route");
    const response = await GET(new NextRequest("http://localhost/api/cron/health"));
    expect(response.status).toBe(503);
    expect((await response.json()).status).toBe("fail");
  });
});
