import { dashboardSearchSchema } from "@/types/schemas/dashboard";
import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { DashboardPage } from "@/client/features/dashboard/DashboardPage";
import { googleConnectionOptions } from "@/client/features/integrations/googleProviders";
import { pageHead } from "@/client/lib/pageHead";
import { queryClient } from "@/client/tanstack-db/queryClient";
import { getProjectVerdict } from "@/serverFunctions/seoUnoVerdict";
import { VerdictLineBanner } from "@/seo-uno/verdict-line-banner";
import { VitalsTilesPanel } from "@/seo-uno/vitals-tiles-panel";

export const Route = createFileRoute("/_app/p/$projectId/")({
  head: () => pageHead("Dashboard"),
  validateSearch: dashboardSearchSchema,
  loader: ({ params }) => {
    // Without Search Console, the dashboard opens on its connect card, which
    // needs this check: start it with the page's data, not after it.
    void queryClient.prefetchQuery(
      googleConnectionOptions("gsc", params.projectId),
    );
  },
  component: DashboardRoute,
});

function DashboardRoute() {
  const { projectId } = Route.useParams();
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const verdict = useQuery({
    queryKey: ["seo-uno", "verdict", projectId],
    queryFn: () => getProjectVerdict({ data: { projectId } }),
  });
  return (
    <div className="flex flex-col gap-[length:var(--o-gap)]">
      {verdict.data ? (
        <>
          <VerdictLineBanner verdict={verdict.data.verdict} />
          <VitalsTilesPanel tiles={verdict.data.tiles} />
        </>
      ) : null}
      <DashboardPage
        key={projectId}
        projectId={projectId}
        tab={search.tab}
        onTabChange={(tab) => void navigate({ search: { tab } })}
      />
    </div>
  );
}
