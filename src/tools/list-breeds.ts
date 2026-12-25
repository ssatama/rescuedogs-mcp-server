import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { apiClient } from "../services/api-client.js";
import { cacheService } from "../services/cache-service.js";
import { formatBreedStatsMarkdown } from "../services/formatters.js";
import { ListBreedsInputSchema } from "../schemas/index.js";
import { ListBreedsOutputShape } from "../schemas/output.js";

export function registerListBreedsTool(server: McpServer): void {
  server.registerTool(
    "rescuedogs_list_breeds",
    {
      title: "List available breeds",
      description:
        "List the breeds that currently have rescue dogs available, with each breed's dog count, number of organizations, breed group and common personality traits; breeds with only 1 or 2 dogs come as names and counts, and not with breed_group, as their group isn't known. Narrow with breed_group, or with min_count to drop breeds with few dogs. Use it to find breed names and groups that exist before filtering rescuedogs_search_dogs by breed or breed_group.",
      inputSchema: ListBreedsInputSchema,
      outputSchema: ListBreedsOutputShape,
      annotations: {
        title: "List available breeds",
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: true,
      },
    },
    async (input) => {
      try {
        const parsed = ListBreedsInputSchema.parse(input);

        // Check cache first
        let stats =
          cacheService.getBreedStats<
            Awaited<ReturnType<typeof apiClient.getBreedStats>>
          >();

        if (!stats) {
          stats = await apiClient.getBreedStats();
          cacheService.setBreedStats(stats);
        }

        const { breed_group, min_count } = parsed;
        const matching = stats.qualifying_breeds.filter(
          (b) =>
            (!breed_group || b.breed_group?.toLowerCase() === breed_group.toLowerCase()) &&
            b.count >= min_count
        );
        // The API doesn't say which group a rare breed belongs to
        const rare = breed_group
          ? []
          : (stats.other_breeds ?? []).filter((b) => b.count >= min_count);
        const shown = matching.slice(0, parsed.limit);
        const filters = [
          parsed.breed_group && `breed_group "${parsed.breed_group}"`,
          parsed.min_count && parsed.min_count > 1 && `min_count ${parsed.min_count}`,
        ].filter(Boolean);
        const filterLabel = filters.length > 0 ? filters.join(" and ") : undefined;
        // Totals describe the breeds matching the filters, of which limit may cut
        // some from the list. The API's own stay platform-wide.
        const totals = {
          total_dogs: [...matching, ...rare].reduce((sum, b) => sum + b.count, 0),
          unique_breeds: matching.length + rare.length,
        };
        const structured = {
          ...totals,
          breeds: shown.map((b) => ({
            primary_breed: b.primary_breed,
            breed_slug: b.breed_slug,
            breed_group: b.breed_group ?? undefined,
            breed_type: b.breed_type ?? undefined,
            count: b.count,
            organization_count: b.organization_count ?? undefined,
            personality_traits: b.personality_traits ?? undefined,
          })),
          ...(rare.length > 0 && { rare_breeds: rare }),
        };

        return {
          structuredContent: structured,
          content: [
            {
              type: "text" as const,
              text:
                parsed.response_format === "json"
                  ? JSON.stringify({
                      ...totals,
                      qualifying_breeds: shown,
                      ...(rare.length > 0 && { rare_breeds: rare }),
                      platform: {
                        total_dogs: stats.total_dogs,
                        unique_breeds: stats.unique_breeds,
                        purebred_count: stats.purebred_count,
                        crossbreed_count: stats.crossbreed_count,
                        breed_groups: stats.breed_groups,
                      },
                    })
                  : formatBreedStatsMarkdown(
                      { ...stats, qualifying_breeds: matching, other_breeds: rare },
                      parsed.limit,
                      filterLabel
                    ),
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
