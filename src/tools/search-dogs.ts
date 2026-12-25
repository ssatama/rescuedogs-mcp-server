import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { apiClient } from "../services/api-client.js";
import { cacheService } from "../services/cache-service.js";
import { resolveBreed } from "../services/breed-resolver.js";
import { homeNotes, householdNotes } from "../services/match-notes.js";
import { getFilterCounts } from "../services/filter-counts.js";
import { formatDogsListMarkdown } from "../services/formatters.js";
import { fetchDogImages, type ImageContent } from "../services/image-service.js";
import { toPublicDogListItem, toPublicDogSummary } from "../services/projection.js";
import { SearchDogsInputSchema } from "../schemas/index.js";
import { SearchDogsOutputShape } from "../schemas/output.js";
import type { Dog, DogFilters, ImagePreset, Organization } from "../types.js";
import {
  AGE_CATEGORY_MAP,
  SEX_MAP,
  SORT_MAP,
  energyFilter,
  normalizeCountryForApi,
  normalizeSize,
} from "../utils/mappings.js";
import { within } from "../utils/within.js";
import { DISPLAY_LIMITS, EXTRA_GRACE_MS } from "../constants.js";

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
        "Search rescue dogs available for adoption from European and UK rescue organizations by concrete criteria: breed, size, age, sex, energy, owner experience, home type, compatibility with children or other pets, the country the adopter lives in, and the country the dog is in. Every filter given must match. Returns one page of summaries (default 10, up to 50) with the total and has_more; page with offset. A query that is exactly a rescue organization's name returns that organization's dogs instead of a text search. Each result has a slug for rescuedogs_get_dog_details and the rescue's adoption_url. When the adopter describes a lifestyle rather than criteria, rescuedogs_match_preferences fits better; when a search returns nothing, rescuedogs_get_filter_counts shows which values still have dogs.",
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
        let note: string | undefined;

        if (searchQuery && !organizationId) {
          let orgs = cacheService.getOrganizations<Organization[]>();
          if (!orgs) {
            // Without the list, the query is still a valid text search, but say so
            orgs = await apiClient
              .getOrganizations({ active_only: true }, true)
              .catch(() => undefined);
            if (orgs) cacheService.setOrganizations(orgs);
            else
              note = `Rescue names could not be checked just now, so "${searchQuery}" was searched as text. If it is a rescue's name, try again in a moment.`;
          }

          const normalizedQuery = normalizeOrgName(searchQuery);
          const matchedOrg = orgs?.find((o) =>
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
            [
              note,
              `"${parsed.breed}" is only part of listed breed names, so it needs the text search that query already uses. Set breed to a listed name (closest: ${breed.match.similar.join(", ")}), or leave out query.`,
            ]
              .filter(Boolean)
              .join(" ")
          );
        }

        const filters: DogFilters = {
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
          location_country: normalizeCountryForApi(parsed.location_country),
          organization_id: organizationId,
          good_with_kids: parsed.good_with_kids,
          good_with_dogs: parsed.good_with_dogs,
          good_with_cats: parsed.good_with_cats,
        };
        const counts = getFilterCounts(filters, true);
        // Handled below, once the search is done
        counts.catch(() => undefined);
        // One more than asked for shows whether there is a next page
        const found = await apiClient.searchDogs({
          ...filters,
          sort: parsed.sort ? SORT_MAP[parsed.sort] : undefined,
          limit: parsed.limit + 1,
          offset: parsed.offset,
        });
        const dogs = found.slice(0, parsed.limit);
        const has_more = found.length > parsed.limit;
        // An extra, so the finished search waits only a moment for it. It can be
        // a few minutes old, so what the page itself shows wins.
        let total = (await within(counts, EXTRA_GRACE_MS))?.total;
        const seen = parsed.offset + found.length;
        if (!has_more && (found.length > 0 || parsed.offset === 0)) total = seen;
        else if (total !== undefined && has_more) total = Math.max(total, seen);

        const notes = dogs.map((dog) => [...householdNotes(dog, parsed), ...homeNotes(dog, parsed)]);
        const withNotes = <T extends object>(project: (dog: Dog) => T) =>
          dogs.map((dog, i) => ({
            ...project(dog),
            ...(notes[i]!.length > 0 && { match_notes: notes[i] }),
          }));

        const page = {
          ...(note && { note }),
          ...(breed && { breed_match: breed.match }),
          ...(total !== undefined && { total }),
          count: dogs.length,
          has_more,
        };
        const structured = {
          ...page,
          dogs: withNotes(toPublicDogSummary),
        };

        if (parsed.response_format === "json") {
          // The text has more of each record than structuredContent's summary
          return {
            structuredContent: structured,
            content: [
              {
                type: "text" as const,
                text: JSON.stringify({ ...page, dogs: withNotes(toPublicDogListItem) }),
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
            note,
            breed?.match.note,
            formatDogsListMarkdown(
              dogs,
              { offset: parsed.offset, hasMore: page.has_more, total },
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
