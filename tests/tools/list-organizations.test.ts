import { describe, it, expect, beforeEach, vi } from "vitest";
import { createMockServer } from "../helpers/mock-server.js";
import { mockOrganization } from "../fixtures/dogs.js";

vi.mock("../../src/services/api-client.js", () => ({
  apiClient: {
    getOrganizations: vi.fn(),
  },
}));

vi.mock("../../src/services/cache-service.js", () => ({
  cacheService: {
    getOrganizations: vi.fn(),
    setOrganizations: vi.fn(),
  },
}));

import { apiClient } from "../../src/services/api-client.js";
import { cacheService } from "../../src/services/cache-service.js";
import { registerListOrganizationsTool } from "../../src/tools/list-organizations.js";

const mockOrgs = [mockOrganization];

describe("rescuedogs_list_organizations handler", () => {
  let getHandler: ReturnType<typeof createMockServer>["getHandler"];

  beforeEach(() => {
    vi.clearAllMocks();
    const { server, getHandler: gh } = createMockServer();
    getHandler = gh;
    registerListOrganizationsTool(server);
  });

  it("returns cached data when no country filter", async () => {
    vi.mocked(cacheService.getOrganizations).mockReturnValue(mockOrgs);

    const handler = getHandler("rescuedogs_list_organizations");
    const result = await handler({});

    expect(cacheService.getOrganizations).toHaveBeenCalled();
    expect(apiClient.getOrganizations).not.toHaveBeenCalled();
    expect(result.content[0]!.text).toContain("Happy Paws Rescue");
  });

  it("fetches and caches on cache miss with no country filter", async () => {
    vi.mocked(cacheService.getOrganizations).mockReturnValue(undefined);
    vi.mocked(apiClient.getOrganizations).mockResolvedValue(mockOrgs);

    const handler = getHandler("rescuedogs_list_organizations");
    await handler({});

    expect(apiClient.getOrganizations).toHaveBeenCalledOnce();
    expect(cacheService.setOrganizations).toHaveBeenCalledWith(mockOrgs);
  });

  it("fetches the full list for the cache and applies limit itself", async () => {
    const many = Array.from({ length: 8 }, (_, i) => ({
      ...mockOrganization,
      id: i + 1,
      name: `Rescue ${i + 1}`,
    }));
    vi.mocked(cacheService.getOrganizations).mockReturnValue(undefined);
    vi.mocked(apiClient.getOrganizations).mockResolvedValue(many);

    const handler = getHandler("rescuedogs_list_organizations");
    const result = await handler({ limit: 3, response_format: "json" });

    expect(apiClient.getOrganizations).toHaveBeenCalledWith(
      expect.not.objectContaining({ limit: expect.anything() })
    );
    expect(cacheService.setOrganizations).toHaveBeenCalledWith(many);
    expect(JSON.parse(result.content[0]!.text!)).toHaveLength(3);
  });

  it("applies limit to a cached list", async () => {
    vi.mocked(cacheService.getOrganizations).mockReturnValue([
      mockOrganization,
      { ...mockOrganization, id: 2, name: "Second Rescue" },
    ]);

    const handler = getHandler("rescuedogs_list_organizations");
    const result = await handler({ limit: 1, response_format: "json" });

    expect(JSON.parse(result.content[0]!.text!)).toHaveLength(1);
  });

  it("skips cache when active_only is false", async () => {
    vi.mocked(apiClient.getOrganizations).mockResolvedValue(mockOrgs);

    const handler = getHandler("rescuedogs_list_organizations");
    await handler({ active_only: false });

    expect(cacheService.getOrganizations).not.toHaveBeenCalled();
    expect(cacheService.setOrganizations).not.toHaveBeenCalled();
    expect(apiClient.getOrganizations).toHaveBeenCalledWith(
      { active_only: false }
    );
  });

  it("filters the full list by the rescue's country and by where it adopts to", async () => {
    vi.mocked(cacheService.getOrganizations).mockReturnValue([
      { ...mockOrganization, name: "London", country: "UK", ships_to: ["UK"] },
      { ...mockOrganization, name: "Sofia", country: "BG", ships_to: ["UK", "DE"] },
      { ...mockOrganization, name: "Berlin", country: "DE", ships_to: ["DE", "AT"] },
    ]);
    const names = async (args: object) => {
      const result = await getHandler("rescuedogs_list_organizations")({
        ...args,
        response_format: "json",
      });
      return JSON.parse(result.content[0]!.text!).map((o: { name: string }) => o.name);
    };

    expect(await names({ country: "GB" })).toEqual(["London"]);
    expect(await names({ adoptable_to_country: "gb" })).toEqual(["London", "Sofia"]);
    expect(await names({ country: "DE", adoptable_to_country: "AT" })).toEqual(["Berlin"]);
    // limit applies after the filters
    expect(await names({ adoptable_to_country: "AT", limit: 1 })).toEqual(["Berlin"]);
  });

  it("passes active_only default of true", async () => {
    vi.mocked(cacheService.getOrganizations).mockReturnValue(undefined);
    vi.mocked(apiClient.getOrganizations).mockResolvedValue(mockOrgs);

    const handler = getHandler("rescuedogs_list_organizations");
    await handler({});

    expect(apiClient.getOrganizations).toHaveBeenCalledWith(
      expect.objectContaining({ active_only: true })
    );
  });

  it("returns JSON format as array", async () => {
    vi.mocked(cacheService.getOrganizations).mockReturnValue(mockOrgs);

    const handler = getHandler("rescuedogs_list_organizations");
    const result = await handler({ response_format: "json" });

    const parsed = JSON.parse(result.content[0]!.text!);
    expect(Array.isArray(parsed)).toBe(true);
    expect(parsed[0].name).toBe("Happy Paws Rescue");
  });

  it("returns isError on API failure", async () => {
    vi.mocked(cacheService.getOrganizations).mockReturnValue(undefined);
    vi.mocked(apiClient.getOrganizations).mockRejectedValue(
      new Error("Connection failed")
    );

    const handler = getHandler("rescuedogs_list_organizations");
    const result = await handler({});

    expect(result.isError).toBe(true);
    expect(result.content[0]!.text).toContain("Connection failed");
  });
});
