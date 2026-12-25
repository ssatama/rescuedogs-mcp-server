import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { getFilterCounts } from "../services/filter-counts.js";
import { formatFilterCountsMarkdown } from "../services/formatters.js";
import { resolveBreed } from "../services/breed-resolver.js";
import { GetFilterCountsInputSchema } from "../schemas/index.js";
import { GetFilterCountsOutputShape } from "../schemas/output.js";
import type { DogFilters } from "../types.js";
import {
  AGE_CATEGORY_MAP,
  SEX_MAP,
  energyFilter,
  normalizeCountryForApi,
  normalizeSize,
} from "../utils/mappings.js";

export function registerGetFilterCountsTool(server: McpServer): void {
  server.registerTool(
    "rescuedogs_get_filter_counts",
    {
      title: "Get filter options",
      description: "Get available filter options with counts based on current filter context, plus the number of matching dogs and how many are good with children, dogs or cats, suit first-time owners, or have low, medium or high energy. Use this to show users valid filter choices that won't result in empty searches.",
      inputSchema: GetFilterCountsInputSchema,
      outputSchema: GetFilterCountsOutputShape,
      annotations: {
        title: "Get filter options",
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: true,
      },
    },
    async (input) => {
      try {
        const parsed = GetFilterCountsInputSchema.parse(input);

        const raw = parsed.current_filters || {};
        const breed = raw.breed ? await resolveBreed(raw.breed) : undefined;
        const params: DogFilters = {
          ...breed?.filter,
          breed_group: raw.breed_group,
          standardized_size: normalizeSize(raw.size),
          age_category: raw.age_category
            ? AGE_CATEGORY_MAP[raw.age_category]
            : undefined,
          sex: raw.sex ? SEX_MAP[raw.sex] : undefined,
          ...energyFilter(raw.energy_level),
          home_type: raw.home_type,
          experience_level: raw.experience_level,
          available_to_country: normalizeCountryForApi(raw.adoptable_to_country),
          location_country: normalizeCountryForApi(raw.location_country),
          organization_id: raw.organization_id,
          good_with_kids: raw.good_with_kids,
          good_with_dogs: raw.good_with_dogs,
          good_with_cats: raw.good_with_cats,
        };

        const counts = await getFilterCounts(params);

        // Sorted by count so the most useful choices come first
        const byCount = <T extends { count: number }>(options: T[]) =>
          [...options].sort((a, b) => b.count - a.count);
        const structured = {
          ...(breed && { breed_match: breed.match }),
          ...(counts.total !== undefined && { total: counts.total }),
          ...(counts.lifestyle && { lifestyle: counts.lifestyle }),
          size_options: counts.size_options,
          age_options: counts.age_options,
          sex_options: counts.sex_options,
          breed_options: counts.breed_options,
          organization_options: byCount(counts.organization_options),
          available_country_options: byCount(counts.available_country_options),
          location_country_options: byCount(counts.location_country_options),
        };

        return {
          structuredContent: structured,
          content: [
            {
              type: "text" as const,
              text:
                parsed.response_format === "json"
                  ? JSON.stringify(structured)
                  : [breed?.match.note, formatFilterCountsMarkdown(structured)]
                      .filter(Boolean)
                      .join("\n\n"),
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
