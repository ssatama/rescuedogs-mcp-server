import { describe, it, expect, beforeEach, vi } from "vitest";
import { createMockServer } from "../helpers/mock-server.js";
import { mockBreedStats } from "../fixtures/dogs.js";

vi.mock("../../src/services/api-client.js", () => ({
  apiClient: {
    getBreedStats: vi.fn(),
  },
}));

vi.mock("../../src/services/cache-service.js", () => ({
  cacheService: {
    getBreedStats: vi.fn(),
    setBreedStats: vi.fn(),
  },
}));

import { apiClient } from "../../src/services/api-client.js";
import { cacheService } from "../../src/services/cache-service.js";
import { registerListBreedsTool } from "../../src/tools/list-breeds.js";

describe("rescuedogs_list_breeds handler", () => {
  let getHandler: ReturnType<typeof createMockServer>["getHandler"];

  beforeEach(() => {
    vi.clearAllMocks();
    const { server, getHandler: gh } = createMockServer();
    getHandler = gh;
    registerListBreedsTool(server);
  });

  it("returns cached data without calling API", async () => {
    vi.mocked(cacheService.getBreedStats).mockReturnValue(mockBreedStats);

    const handler = getHandler("rescuedogs_list_breeds");
    const result = await handler({});

    expect(cacheService.getBreedStats).toHaveBeenCalled();
    expect(apiClient.getBreedStats).not.toHaveBeenCalled();
    expect(result.content[0]!.text).toContain("Available Breeds");
  });

  it("fetches from API on cache miss and caches result", async () => {
    vi.mocked(cacheService.getBreedStats).mockReturnValue(undefined);
    vi.mocked(apiClient.getBreedStats).mockResolvedValue(mockBreedStats);

    const handler = getHandler("rescuedogs_list_breeds");
    await handler({});

    expect(apiClient.getBreedStats).toHaveBeenCalledOnce();
    expect(cacheService.setBreedStats).toHaveBeenCalledWith(mockBreedStats);
  });

  it("filters by breed_group (case-insensitive)", async () => {
    vi.mocked(cacheService.getBreedStats).mockReturnValue(mockBreedStats);

    const handler = getHandler("rescuedogs_list_breeds");
    const result = await handler({
      breed_group: "retrievers",
      response_format: "json",
    });

    const parsed = JSON.parse(result.content[0]!.text!);
    expect(parsed.qualifying_breeds).toHaveLength(1);
    expect(parsed.qualifying_breeds[0].primary_breed).toBe("Golden Retriever");
  });

  it("filters by min_count", async () => {
    vi.mocked(cacheService.getBreedStats).mockReturnValue(mockBreedStats);

    const handler = getHandler("rescuedogs_list_breeds");
    const result = await handler({ min_count: 100, response_format: "json" });

    const parsed = JSON.parse(result.content[0]!.text!);
    // Only Golden Retriever has count 120, German Shepherd has 95
    expect(parsed.qualifying_breeds).toHaveLength(1);
    expect(parsed.qualifying_breeds[0].primary_breed).toBe("Golden Retriever");
  });

  it("applies both breed_group and min_count filters", async () => {
    vi.mocked(cacheService.getBreedStats).mockReturnValue(mockBreedStats);

    const handler = getHandler("rescuedogs_list_breeds");
    const result = await handler({
      breed_group: "Shepherds",
      min_count: 100,
      response_format: "json",
    });

    const parsed = JSON.parse(result.content[0]!.text!);
    // German Shepherd is in Shepherds group but has count 95 < 100
    expect(parsed.qualifying_breeds).toHaveLength(0);
  });

  it("labels platform totals and counts the filtered list in markdown", async () => {
    vi.mocked(cacheService.getBreedStats).mockReturnValue(mockBreedStats);

    const handler = getHandler("rescuedogs_list_breeds");
    const result = await handler({ breed_group: "retrievers" });

    const text = result.content[0]!.text!;
    expect(text).toContain('Showing 1 breed (120 dogs) matching breed_group "retrievers".');
    expect(text).toContain("Platform-wide totals");
    expect(text).toContain("Golden Retriever");
    expect(text).not.toContain("German Shepherd");
  });

  it("says how many breeds matched when limit cuts the filtered list", async () => {
    vi.mocked(cacheService.getBreedStats).mockReturnValue(mockBreedStats);

    const handler = getHandler("rescuedogs_list_breeds");
    const result = await handler({ min_count: 50, limit: 1 });

    expect(result.content[0]!.text).toContain(
      "Showing 1 of 2 breeds matching min_count 50 (120 of 215 dogs). Increase limit to see more."
    );
  });

  it("says so in markdown when no breed matches the filters", async () => {
    vi.mocked(cacheService.getBreedStats).mockReturnValue(mockBreedStats);

    const handler = getHandler("rescuedogs_list_breeds");
    const result = await handler({ breed_group: "Shepherds", min_count: 100 });

    expect(result.content[0]!.text).toContain(
      'No breeds match breed_group "Shepherds" and min_count 100.'
    );
  });

  it("leaves unfiltered markdown without a filter summary", async () => {
    vi.mocked(cacheService.getBreedStats).mockReturnValue(mockBreedStats);

    const handler = getHandler("rescuedogs_list_breeds");
    const result = await handler({});

    expect(result.content[0]!.text).not.toContain("Platform-wide totals");
  });

  it("returns JSON format with breed stats object", async () => {
    vi.mocked(cacheService.getBreedStats).mockReturnValue(mockBreedStats);

    const handler = getHandler("rescuedogs_list_breeds");
    const result = await handler({ response_format: "json" });

    const parsed = JSON.parse(result.content[0]!.text!);
    expect(parsed).toMatchObject({ total_dogs: 215, platform: { total_dogs: 1500 } });
    expect(parsed.qualifying_breeds).toHaveLength(2);
  });

  // Regression: 42 of 98 breeds were missing, with no sign that they were
  it("lists rare breeds, except by group, which the API doesn't give for them", async () => {
    const rare = [
      { primary_breed: "Border Terrier", count: 2 },
      { primary_breed: "Dalmatian", count: 1 },
    ];
    vi.mocked(cacheService.getBreedStats).mockReturnValue({ ...mockBreedStats, other_breeds: rare });
    const handler = getHandler("rescuedogs_list_breeds");

    const all = await handler({ limit: 1 });
    expect(all.structuredContent).toMatchObject({
      total_dogs: 218,
      unique_breeds: 4,
      rare_breeds: rare,
    });
    expect(all.content[0]!.text).toContain("Border Terrier (2), Dalmatian (1)");

    const atLeastTwo = await handler({ min_count: 2 });
    expect(atLeastTwo.structuredContent).toMatchObject({ unique_breeds: 3, rare_breeds: [rare[0]] });

    const group = await handler({ breed_group: "Retrievers" });
    expect(group.structuredContent).toMatchObject({ unique_breeds: 1 });
    expect(group.structuredContent).not.toHaveProperty("rare_breeds");
  });

  it("returns isError on API failure", async () => {
    vi.mocked(cacheService.getBreedStats).mockReturnValue(undefined);
    vi.mocked(apiClient.getBreedStats).mockRejectedValue(
      new Error("Server error")
    );

    const handler = getHandler("rescuedogs_list_breeds");
    const result = await handler({});

    expect(result.isError).toBe(true);
    expect(result.content[0]!.text).toContain("Server error");
  });
});
