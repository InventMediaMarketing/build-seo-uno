// Binds the REST handler to the Worker runtime (auth + env + cache). Routes
// import only this file, so upstream route code stays a few lines.
import { resolveUserContextFromHeaders } from "@/middleware/ensure-user/resolve";
import { handleFeedsRequest, type FeedsRoute } from "./http";
import { keywordPlannerRuntimeDeps } from "./runtime";

export function handleFeedsRoute(request: Request, route: FeedsRoute) {
  return handleFeedsRequest(request, route, {
    authenticate: resolveUserContextFromHeaders,
    service: keywordPlannerRuntimeDeps(),
  });
}
