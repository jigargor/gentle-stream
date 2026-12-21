/**
 * GET /api/cron/health
 *
 * Read-only status of every pipeline stage (database, ingest, tagger, moderation,
 * translation, RSS feeds, LLM providers, game pools). Never runs a job.
 * `?probe=llm` also validates the Anthropic key via the free models endpoint.
 *
 * Requires Authorization: Bearer <CRON_SECRET>. Returns 503 when any check fails.
 */
import { NextRequest, NextResponse } from "next/server";
import { isAuthorizedCronRequest } from "@/lib/cron/verifyRequest";
import { API_ERROR_CODES, apiErrorResponse, internalErrorResponse } from "@/lib/api/errors";
import { getSystemHealth } from "@/lib/health/system-health";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  if (!isAuthorizedCronRequest(request)) {
    return apiErrorResponse({
      request,
      status: 401,
      code: API_ERROR_CODES.UNAUTHORIZED,
      message: "Unauthorized",
    });
  }

  try {
    const shouldProbeLlm = request.nextUrl.searchParams.get("probe") === "llm";
    const report = await getSystemHealth({ shouldProbeLlm });
    return NextResponse.json(report, {
      status: report.status === "fail" ? 503 : 200,
      headers: { "Cache-Control": "no-store" },
    });
  } catch (error: unknown) {
    return internalErrorResponse({ request, error });
  }
}
