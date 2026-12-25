import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { apiClient } from "../services/api-client.js";
import { cacheService } from "../services/cache-service.js";
import { formatStatisticsMarkdown } from "../services/formatters.js";
import { CACHE_TTL, EXTRA_GRACE_MS } from "../constants.js";
import { within } from "../utils/within.js";
import { GetStatisticsInputSchema } from "../schemas/index.js";
import { GetStatisticsOutputShape } from "../schemas/output.js";

export function registerGetStatisticsTool(server: McpServer): void {
  server.registerTool(
    "rescuedogs_get_statistics",
    {
      title: "Get platform statistics",
      description:
        "Get platform-wide totals: how many rescue dogs are available, how many organizations list them, how many were listed this week, and dog counts by the country the dog is in and by the country its rescue is based in. Takes no filters. For counts under specific criteria use rescuedogs_get_filter_counts, and for per-rescue details rescuedogs_list_organizations.",
      inputSchema: GetStatisticsInputSchema,
      outputSchema: GetStatisticsOutputShape,
      annotations: {
        title: "Get platform statistics",
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: true,
      },
    },
    async (input) => {
      try {
        const parsed = GetStatisticsInputSchema.parse(input);

        // Check cache first
        let stats =
          cacheService.getStatistics<
            Awaited<ReturnType<typeof apiClient.getStatistics>>
          >();

        if (!stats) {
          const locations = apiClient.getLocationCounts(true);
          // Handled below, once the totals are in
          locations.catch(() => undefined);
          const totals = await apiClient.getStatistics();
          // An extra: the totals stand without it
          const dog_locations = await within(locations, EXTRA_GRACE_MS);
          stats = { ...totals, dog_locations };
          cacheService.setStatistics(stats, dog_locations ? undefined : CACHE_TTL.INCOMPLETE);
        }

        const structured = {
          total_dogs: stats.total_dogs,
          total_organizations: stats.total_organizations,
          new_this_week: stats.organizations.reduce((sum, org) => sum + org.new_this_week, 0),
          ...(stats.dog_locations && {
            dog_locations: stats.dog_locations.map(({ code, count }) => ({ country: code, count })),
          }),
          countries: stats.countries.map((c) => ({
            country: c.country,
            count: c.count,
          })),
          organizations: stats.organizations.map((org) => ({
            id: org.id,
            name: org.name,
            country: org.country,
            dog_count: org.dog_count,
          })),
        };

        return {
          structuredContent: structured,
          content: [
            {
              type: "text" as const,
              text:
                parsed.response_format === "json"
                  ? JSON.stringify(structured)
                  : formatStatisticsMarkdown(stats),
            },
          ],
        };
      } catch (error) {
        return {
          isError: true,
          content: [
            {
              type: "text" as const,
              text: `Error: ${error instanceof Error ? error.message : "An unexpected error occurred"}`,
            },
          ],
        };
      }
    }
  );
}
