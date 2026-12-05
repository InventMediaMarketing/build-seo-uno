import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import { resolveUserContextFromHeaders } from "@/middleware/ensure-user/resolve";
import { ProjectService } from "@/server/features/projects/services/ProjectService";
import { AppError } from "@/server/lib/errors";
import { responseForAppError } from "@/server/lib/http-errors";
import {
  loadSiteBriefForProject,
  siteBriefQuerySchema,
} from "@/serverFunctions/seoUnoBrief";

const paramsSchema = z.object({
  projectId: z.string().min(1),
});

export const Route = createFileRoute("/api/seo-uno/projects/$projectId/brief")({
  server: {
    handlers: {
      GET: async ({ params, request }) => {
        try {
          const parsed = paramsSchema.safeParse(params);
          if (!parsed.success) {
            throw new AppError("VALIDATION_ERROR", "Invalid project.");
          }
          const url = new URL(request.url);
          const query = siteBriefQuerySchema.safeParse({
            query: url.searchParams.get("query") ?? undefined,
            location: url.searchParams.get("location") ?? undefined,
            engine: url.searchParams.get("engine") ?? undefined,
          });
          if (!query.success) {
            throw new AppError("VALIDATION_ERROR", "Invalid brief query.");
          }
          const context = await resolveUserContextFromHeaders(request.headers);
          const project = await ProjectService.getAccessibleProject(
            context,
            parsed.data.projectId,
          );
          if (!project) throw new AppError("NOT_FOUND");
          const brief = await loadSiteBriefForProject({
            projectId: project.id,
            domain: project.domain ?? "",
            ...query.data,
          });
          return Response.json(brief, {
            headers: { "Cache-Control": "private, no-store" },
          });
        } catch (error) {
          const response = responseForAppError(error, "Brief unavailable.");
          response.headers.set("Cache-Control", "private, no-store");
          return response;
        }
      },
    },
  },
});
