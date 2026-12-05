/**
 * REST face of the Keyword Planner feed (/api/v1/feeds/...). Thin: validates,
 * calls the same service as the dashboard and MCP tools, and always returns
 * JSON that carries the not-connected state and per-row source/provider/pulled_at.
 *
 * A not-connected feed answers HTTP 200 with {connected:false, reason, rows:[]}
 * so bots get the same payload the UI shows. Real failures use 4xx/5xx.
 */
import { AppError } from "@/server/lib/errors";
import {
  KEYWORD_PLANNER_FEED_ID,
  KEYWORD_PLANNER_FEED_NAME,
  KEYWORD_PLANNER_PROVIDER,
} from "./config";
import { KeywordPlannerApiError } from "./client";
import {
  ideasInputSchema,
  metricsInputSchema,
  toIdeasInput,
  toMetricsInput,
} from "./schemas";
import {
  getKeywordIdeas,
  getKeywordMetrics,
  getKeywordPlannerStatus,
  type KeywordPlannerServiceDeps,
} from "./service";

export type FeedsRoute = "list" | "status" | "ideas" | "metrics";

export type FeedsHttpDeps = {
  /** Throws an AppError (UNAUTHENTICATED...) when the caller is not allowed. */
  authenticate: (headers: Headers) => Promise<unknown>;
  service: KeywordPlannerServiceDeps;
};

function json(body: unknown, status = 200, headers?: Record<string, string>) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", ...headers },
  });
}

function statusForApiError(error: KeywordPlannerApiError): number {
  switch (error.code) {
    case "rate_limited":
      return 429;
    case "invalid_request":
      return 400;
    default:
      return 502;
  }
}

export async function handleFeedsRequest(
  request: Request,
  route: FeedsRoute,
  deps: FeedsHttpDeps,
): Promise<Response> {
  try {
    await deps.authenticate(request.headers);
  } catch (error) {
    if (error instanceof AppError && error.code === "UNAUTHENTICATED") {
      return json(
        { error: { code: "unauthenticated", message: "Sign in required." } },
        401,
      );
    }
    return json(
      { error: { code: "unauthenticated", message: "Authentication failed." } },
      401,
    );
  }

  const wantsPost = route === "ideas" || route === "metrics";
  if (wantsPost && request.method !== "POST") {
    return json(
      { error: { code: "method_not_allowed", message: "Use POST." } },
      405,
      { Allow: "POST" },
    );
  }
  if (!wantsPost && request.method !== "GET") {
    return json(
      { error: { code: "method_not_allowed", message: "Use GET." } },
      405,
      { Allow: "GET" },
    );
  }

  try {
    if (route === "list" || route === "status") {
      const status = await getKeywordPlannerStatus(deps.service);
      if (route === "status") return json(status);
      return json({
        feeds: [
          {
            id: KEYWORD_PLANNER_FEED_ID,
            name: KEYWORD_PLANNER_FEED_NAME,
            provider: KEYWORD_PLANNER_PROVIDER,
            connected: status.connected,
            reason: status.reason,
            reason_code: status.reason_code,
          },
        ],
      });
    }

    let payload: unknown;
    try {
      payload = await request.json();
    } catch {
      return json(
        { error: { code: "invalid_request", message: "Body must be JSON." } },
        400,
      );
    }

    if (route === "ideas") {
      const parsed = ideasInputSchema.safeParse(payload);
      if (!parsed.success) {
        return json(
          {
            error: {
              code: "invalid_request",
              message: parsed.error.issues.map((i) => i.message).join("; "),
            },
          },
          400,
        );
      }
      return json(
        await getKeywordIdeas(toIdeasInput(parsed.data), deps.service),
      );
    }

    const parsed = metricsInputSchema.safeParse(payload);
    if (!parsed.success) {
      return json(
        {
          error: {
            code: "invalid_request",
            message: parsed.error.issues.map((i) => i.message).join("; "),
          },
        },
        400,
      );
    }
    return json(
      await getKeywordMetrics(toMetricsInput(parsed.data), deps.service),
    );
  } catch (error) {
    if (error instanceof KeywordPlannerApiError) {
      return json(
        {
          error: {
            code: error.code,
            message: error.message,
            request_id: error.requestId,
          },
        },
        statusForApiError(error),
        error.code === "rate_limited" ? { "Retry-After": "1" } : undefined,
      );
    }
    console.error("[keyword-planner] unexpected error");
    return json(
      {
        error: {
          code: "internal_error",
          message: "Keyword Planner request failed.",
        },
      },
      500,
    );
  }
}
