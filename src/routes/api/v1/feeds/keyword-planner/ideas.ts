import { createFileRoute } from "@tanstack/react-router";
import { handleFeedsRoute } from "@/seo-uno/feeds/keyword-planner/route-handler";

export const Route = createFileRoute("/api/v1/feeds/keyword-planner/ideas")({
  server: {
    handlers: {
      GET: ({ request }: { request: Request }) =>
        handleFeedsRoute(request, "ideas"),
      POST: ({ request }: { request: Request }) =>
        handleFeedsRoute(request, "ideas"),
    },
  },
});
