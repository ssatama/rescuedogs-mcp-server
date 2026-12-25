import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { findMatches } from "../services/matching.js";
import { formatDogsListMarkdown } from "../services/formatters.js";
import { fetchDogImages, type ImageContent } from "../services/image-service.js";
import { toPublicDog, toPublicDogSummary } from "../services/projection.js";
import { MatchPreferencesInputSchema } from "../schemas/index.js";
import { MatchPreferencesOutputShape } from "../schemas/output.js";
import {
  ENERGY_PREFERENCE,
  EXPERIENCE_ACCEPTED,
  normalizeCountryForApi,
} from "../utils/mappings.js";
import { DISPLAY_LIMITS } from "../constants.js";
import type { Dog } from "../types.js";

export function registerMatchPreferencesTool(server: McpServer): void {
  server.registerTool(
    "rescuedogs_match_preferences",
    {
      title: "Match dogs to lifestyle",
      description:
        "Find dogs for an adopter who describes their lifestyle rather than concrete criteria: living situation, activity level and dog experience, optionally children, other dogs, cats and the country they live in. Children, pets, country and experience are strict: only dogs recorded as suitable are returned, with a match_note on a qualified yes such as older children only, and owners also see dogs that need less experience than they have. Energy and an apartment home are preferences: the best matches come first, then the closest others and dogs whose energy level isn't known, each with match_notes on what differs. Returns up to 20 dogs (default 5) with no pagination. To page through results or set exact filters, use rescuedogs_search_dogs.",
      inputSchema: MatchPreferencesInputSchema,
      outputSchema: MatchPreferencesOutputShape,
      annotations: {
        title: "Match dogs to lifestyle",
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: true,
      },
    },
    async (input) => {
      try {
        const parsed = MatchPreferencesInputSchema.parse(input);

        const { matches, incomplete } = await findMatches(
          parsed,
          {
            available_to_country: normalizeCountryForApi(
              parsed.adoptable_to_country
            ),
            good_with_kids: parsed.has_children,
            good_with_dogs: parsed.has_other_dogs,
            good_with_cats: parsed.has_cats,
            sort: "recommended",
          },
          parsed.limit
        );
        const dogs = matches.map((m) => m.dog);
        const withNotes = <T extends object>(project: (dog: Dog) => T) =>
          matches.map(({ dog, notes }) => ({
            ...project(dog),
            ...(notes.length > 0 && { match_notes: notes }),
          }));

        const experience = EXPERIENCE_ACCEPTED[parsed.experience]!.filter(
          (level) => level !== undefined
        );
        const structured = {
          count: dogs.length,
          ...(incomplete && { incomplete }),
          matched_criteria: {
            ...(parsed.living_situation === "apartment" && {
              home_type: ["apartment_ok", "house_preferred"],
            }),
            energy_level: [...ENERGY_PREFERENCE[parsed.activity_level]!],
            ...(experience.length > 0 && { experience_level: experience }),
            // Only filters actually applied: the API ignores false
            ...(parsed.has_children && { good_with_kids: true }),
            ...(parsed.has_other_dogs && { good_with_dogs: true }),
            ...(parsed.has_cats && { good_with_cats: true }),
          },
          dogs: withNotes(toPublicDogSummary),
        };

        if (parsed.response_format === "json") {
          // Text keeps the full records it returned in 2.0.0.
          return {
            structuredContent: structured,
            content: [
              {
                type: "text" as const,
                text: JSON.stringify(
                  {
                    count: structured.count,
                    ...(incomplete && { incomplete }),
                    matched_criteria: structured.matched_criteria,
                    dogs: withNotes(toPublicDog),
                  },
                  null,
                  2
                ),
              },
            ],
          };
        }

        const content: Array<
          | { type: "text"; text: string }
          | ImageContent
        > = [];

        // Add header with matched criteria
        const compatibilityLines = [
          parsed.has_children !== undefined
            ? `- Has Children: ${parsed.has_children ? "Yes" : "No"}`
            : "",
          parsed.has_other_dogs !== undefined
            ? `- Has Other Dogs: ${parsed.has_other_dogs ? "Yes" : "No"}`
            : "",
          parsed.has_cats !== undefined
            ? `- Has Cats: ${parsed.has_cats ? "Yes" : "No"}`
            : "",
        ]
          .filter(Boolean)
          .join("\n");

        const header = `# Dogs Matching Your Preferences

**Your Profile:**
- Living Situation: ${parsed.living_situation.replace(/_/g, " ")}
- Activity Level: ${parsed.activity_level}
- Experience: ${parsed.experience.replace(/_/g, " ")}
${parsed.adoptable_to_country ? `- Adopting to: ${parsed.adoptable_to_country}` : ""}
${compatibilityLines}

`;

        content.push({
          type: "text" as const,
          text:
            header +
            (incomplete
              ? "*Part of the search failed, so there may be more or better matches. Try again in a moment.*\n\n"
              : "") +
            formatDogsListMarkdown(
              dogs,
              undefined,
              matches.map((m) => m.notes)
            ),
        });

        // Add images if requested
        if (parsed.include_images && dogs.length > 0) {
          const images = await fetchDogImages(
            dogs.slice(0, DISPLAY_LIMITS.MAX_IMAGES).map((d) => d.primary_image_url),
            "thumbnail"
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
