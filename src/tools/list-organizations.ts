import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { apiClient } from "../services/api-client.js";
import { cacheService } from "../services/cache-service.js";
import { formatOrganizationsListMarkdown } from "../services/formatters.js";
import { ListOrganizationsInputSchema } from "../schemas/index.js";
import { ListOrganizationsOutputShape } from "../schemas/output.js";
import { normalizeCountryForApi } from "../utils/mappings.js";
import { toPublicOrganization } from "../services/projection.js";
import type { Organization } from "../types.js";

export function registerListOrganizationsTool(server: McpServer): void {
  server.registerTool(
    "rescuedogs_list_organizations",
    {
      title: "List rescue organizations",
      description:
        "List rescue organizations with each one's country and city, the countries it adopts to, its adoption fees, website and number of available dogs. Each has a numeric id to pass as organization_id to rescuedogs_search_dogs. Filter by the organization's country, or by the country the adopter lives in, with an ISO code (GB and UK both work); active_only (default true) returns active organizations only. Returns up to 50 (default 20).",
      inputSchema: ListOrganizationsInputSchema,
      outputSchema: ListOrganizationsOutputShape,
      annotations: {
        title: "List rescue organizations",
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: true,
      },
    },
    async (input) => {
      try {
        const parsed = ListOrganizationsInputSchema.parse(input);

        // The cache entry is shared with search_dogs' organization-name
        // matching, so it only ever holds the full active list: the filters
        // are applied below.
        let orgs = parsed.active_only
          ? cacheService.getOrganizations<Organization[]>()
          : undefined;
        if (!orgs) {
          orgs = await apiClient.getOrganizations({ active_only: parsed.active_only });
          if (parsed.active_only) cacheService.setOrganizations(orgs);
        }

        const country = normalizeCountryForApi(parsed.country);
        const adoptsTo = normalizeCountryForApi(parsed.adoptable_to_country);
        orgs = orgs
          .filter(
            (org) =>
              (!country || normalizeCountryForApi(org.country) === country) &&
              (!adoptsTo || org.ships_to.some((c) => normalizeCountryForApi(c) === adoptsTo))
          )
          .slice(0, parsed.limit);

        const structured = {
          count: orgs.length,
          organizations: orgs.map(toPublicOrganization),
        };

        return {
          structuredContent: structured,
          content: [
            {
              type: "text" as const,
              text:
                parsed.response_format === "json"
                  ? JSON.stringify(structured.organizations)
                  : formatOrganizationsListMarkdown(orgs),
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
