import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { apiClient } from "../services/api-client.js";
import { cacheService } from "../services/cache-service.js";
import { resolveBreed } from "../services/breed-resolver.js";
import { homeNotes, householdNotes } from "../services/match-notes.js";
import { formatDogsListMarkdown } from "../services/formatters.js";
import { fetchDogImages, type ImageContent } from "../services/image-service.js";
import { toPublicDog, toPublicDogSummary } from "../services/projection.js";
import { SearchDogsInputSchema } from "../schemas/index.js";
import { SearchDogsOutputShape } from "../schemas/output.js";
import type { Dog, ImagePreset, Organization } from "../types.js";
import {
  AGE_CATEGORY_MAP,
  SEX_MAP,
  SORT_MAP,
  energyFilter,
  normalizeCountryForApi,
  normalizeSize,
} from "../utils/mappings.js";
import { DISPLAY_LIMITS } from "../constants.js";

function normalizeOrgName(value: string): string {
  return value.trim().toLowerCase().replace(/\s+/g, " ");
}

// The forms a user plausibly types for an organization: its full name, the
// name without a trailing German "e.V.", and an acronym that precedes a
// parenthetical expansion. Matching stays exact against this set — substring
// matching is what made a dog named "Daisy" resolve to "Daisy Family Rescue".
function orgNameAliases(name: string): string[] {
  return [
    name,
    name.replace(/\s*\(.*?\)\s*/g, " "),
    name.replace(/[\s,]*e\.?\s*v\.?\s*$/i, ""),
  ]
    .map(normalizeOrgName)
    .filter(Boolean);
}

export function registerSearchDogsTool(server: McpServer): void {
  server.registerTool(
    "rescuedogs_search_dogs",
    {
      title: "Search rescue dogs",
      description:
        "Search rescue dogs available for adoption from European and UK rescue organizations by concrete criteria: breed, size, age, sex, energy, owner experience, home type, compatibility with children or other pets, and the country the adopter lives in. Every filter given must match. Returns one page of summaries (default 10, up to 50) with has_more; page with offset. A query that is exactly a rescue organization's name returns that organization's dogs instead of a text search. Each result has a slug for rescuedogs_get_dog_details and the rescue's adoption_url. When the adopter describes a lifestyle rather than criteria, rescuedogs_match_preferences fits better; when a search returns nothing, rescuedogs_get_filter_counts shows which values still have dogs.",
      inputSchema: SearchDogsInputSchema,
      outputSchema: SearchDogsOutputShape,
      annotations: {
        title: "Search rescue dogs",
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: true,
      },
    },
    async (input) => {
      try {
        const parsed = SearchDogsInputSchema.parse(input);

        // Map age_category to capitalized form for backend
        const mappedAgeCategory = parsed.age_category
          ? AGE_CATEGORY_MAP[parsed.age_category]
          : undefined;

        // A query that is exactly an organization's name is a request for that
        // organization's dogs, so swap it for an organization_id filter. The
        // match must be exact: substring matching treated a dog named "Daisy"
        // as a request for "Daisy Family Rescue e.V.", returning that org's
        // whole roster and hiding every actual Daisy.
        let organizationId = parsed.organization_id;
        let searchQuery = parsed.query;

        if (searchQuery && !organizationId) {
          let orgs = cacheService.getOrganizations<Organization[]>();
          if (!orgs) {
            orgs = await apiClient.getOrganizations({ active_only: true });
            cacheService.setOrganizations(orgs);
          }

          const normalizedQuery = normalizeOrgName(searchQuery);
          const matchedOrg = orgs.find((o) =>
            orgNameAliases(o.name).includes(normalizedQuery)
          );

          if (matchedOrg) {
            organizationId = matchedOrg.id;
            searchQuery = undefined;
          }
        }

        const breed = parsed.breed ? await resolveBreed(parsed.breed, Boolean(searchQuery)) : undefined;
        if (breed?.filter.search && searchQuery) {
          // Both need the API's one text search
          throw new Error(
            `"${parsed.breed}" is only part of listed breed names, so it needs the text search that query already uses. Set breed to a listed name (closest: ${breed.match.similar.join(", ")}), or leave out query.`
          );
        }

        const dogs = await apiClient.searchDogs({
          search: searchQuery,
          ...breed?.filter,
          breed_group: parsed.breed_group,
          standardized_size: normalizeSize(parsed.size),
          age_category: mappedAgeCategory,
          sex: parsed.sex ? SEX_MAP[parsed.sex] : undefined,
          ...energyFilter(parsed.energy_level),
          home_type: parsed.home_type,
          experience_level: parsed.experience_level,
          available_to_country: normalizeCountryForApi(
            parsed.adoptable_to_country
          ),
          organization_id: organizationId,
          good_with_kids: parsed.good_with_kids,
          good_with_dogs: parsed.good_with_dogs,
          good_with_cats: parsed.good_with_cats,
          sort: parsed.sort ? SORT_MAP[parsed.sort] : undefined,
          limit: parsed.limit,
          offset: parsed.offset,
        });

        const notes = dogs.map((dog) => [...householdNotes(dog, parsed), ...homeNotes(dog, parsed)]);
        const withNotes = <T extends object>(project: (dog: Dog) => T) =>
          dogs.map((dog, i) => ({
            ...project(dog),
            ...(notes[i]!.length > 0 && { match_notes: notes[i] }),
          }));

        const structured = {
          ...(breed && { breed_match: breed.match }),
          count: dogs.length,
          has_more: dogs.length === parsed.limit,
          dogs: withNotes(toPublicDogSummary),
        };

        if (parsed.response_format === "json") {
          // Text keeps the full records it returned in 2.0.0; only
          // structuredContent uses the lighter summary shape.
          return {
            structuredContent: structured,
            content: [
              {
                type: "text" as const,
                text: JSON.stringify(
                  {
                    ...(breed && { breed_match: breed.match }),
                    count: dogs.length,
                    dogs: withNotes(toPublicDog),
                    has_more: dogs.length === parsed.limit,
                  },
                  null,
                  2
                ),
              },
            ],
          };
        }

        // Build response content
        const content: Array<
          | { type: "text"; text: string }
          | ImageContent
        > = [];

        // Add text content
        content.push({
          type: "text" as const,
          text: [
            breed?.match.note,
            formatDogsListMarkdown(
              dogs,
              { offset: parsed.offset ?? 0, limit: parsed.limit ?? 10 },
              notes
            ),
          ]
            .filter(Boolean)
            .join("\n\n"),
        });

        // Add images if requested
        if (parsed.include_images && dogs.length > 0) {
          const images = await fetchDogImages(
            dogs.slice(0, DISPLAY_LIMITS.MAX_IMAGES).map((d) => d.primary_image_url),
            parsed.image_preset as ImagePreset
          );

          for (let i = 0; i < images.length; i++) {
            const img = images[i];
            if (img) {
              content.push({
                type: "text" as const,
                text: `\n**${dogs[i]?.name}:**`,
              });
              content.push(img);
            }
          }
        }

        return { structuredContent: structured, content };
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
