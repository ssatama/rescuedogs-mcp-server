import { describe, it, expect, beforeEach, vi } from "vitest";
import { createMockServer } from "../helpers/mock-server.js";
import {
  mockFilterCounts,
  mockDog,
  mockDog2,
  mockOrganization,
  mockImageContent,
} from "../fixtures/dogs.js";

vi.mock("../../src/services/api-client.js", () => ({
  apiClient: {
    searchDogs: vi.fn(),
    getOrganizations: vi.fn(),
    suggestBreeds: vi.fn(),
    getFilterCounts: vi.fn(),
  },
}));

vi.mock("../../src/services/cache-service.js", () => ({
  cacheService: {
    getOrganizations: vi.fn(),
    setOrganizations: vi.fn(),
    getFilterCounts: vi.fn(),
    setFilterCounts: vi.fn(),
    getBreedSuggestions: vi.fn(),
    setBreedSuggestions: vi.fn(),
  },
}));

vi.mock("../../src/services/image-service.js", () => ({
  fetchDogImages: vi.fn(),
}));

import { apiClient } from "../../src/services/api-client.js";
import { cacheService } from "../../src/services/cache-service.js";
import { fetchDogImages } from "../../src/services/image-service.js";
import { registerSearchDogsTool } from "../../src/tools/search-dogs.js";

describe("rescuedogs_search_dogs handler", () => {
  let getHandler: ReturnType<typeof createMockServer>["getHandler"];

  beforeEach(() => {
    vi.clearAllMocks();
    const { server, getHandler: gh } = createMockServer();
    getHandler = gh;
    registerSearchDogsTool(server);
  });

  // Regression: 27 of the API's 46 apartment_ok dogs are guesses, and most
  // good_with_kids dogs suit older children only
  it("notes a filter that a dog passes on a guess or a qualified answer", async () => {
    const profile = { ...mockDog.dog_profiler_data, home_type: "apartment_ok" as const };
    vi.mocked(apiClient.searchDogs).mockResolvedValue([
      {
        ...mockDog,
        dog_profiler_data: {
          ...profile,
          good_with_children: "older_children",
          confidence_scores: { home_type: 0.4 },
        },
      },
      {
        ...mockDog2,
        dog_profiler_data: { ...profile, good_with_children: "yes", confidence_scores: {} },
      },
    ]);

    const handler = getHandler("rescuedogs_search_dogs");
    const result = await handler({ home_type: "apartment_ok", good_with_kids: true });

    const dogs = result.structuredContent!.dogs as Array<{ match_notes?: string[] }>;
    expect(dogs[0]!.match_notes).toEqual([
      "children: older children only",
      "not known whether an apartment suits",
    ]);
    expect(dogs[1]).not.toHaveProperty("match_notes");
    expect(result.content[0]!.text).toContain("**Not a full match:** children: older children only");
  });

  // Regression: `breed` matched only the rescue's own wording, so a name from
  // rescuedogs_list_breeds found a fraction of the dogs counted there
  it("filters by the listed breed, and reports it", async () => {
    vi.mocked(apiClient.searchDogs).mockResolvedValue([mockDog]);
    vi.mocked(apiClient.suggestBreeds).mockResolvedValue([
      { name: "Golden Retriever", slug: "golden-retriever", count: 2, matched_synonym: null },
    ]);

    const handler = getHandler("rescuedogs_search_dogs");
    const result = await handler({ breed: "Golden Retriever" });

    expect(apiClient.searchDogs).toHaveBeenCalledWith(
      expect.objectContaining({ primary_breed: "Golden Retriever" })
    );
    expect(result.isError).toBeUndefined();
    expect(result.structuredContent).toMatchObject({
      breed_match: { requested: "Golden Retriever", matched: "Golden Retriever" },
    });
  });

  it("treats a blank query as not set", async () => {
    vi.mocked(apiClient.searchDogs).mockResolvedValue([mockDog]);
    vi.mocked(apiClient.suggestBreeds).mockResolvedValue([
      { name: "Siberian Husky", slug: "siberian-husky", count: 15, matched_synonym: null },
    ]);

    const handler = getHandler("rescuedogs_search_dogs");
    const result = await handler({ breed: "Husky", query: " " });

    expect(result.isError).toBeUndefined();
    expect(apiClient.searchDogs).toHaveBeenCalledWith(expect.objectContaining({ search: "Husky" }));
  });

  it("names the closest breeds when a query rules out the text search", async () => {
    vi.mocked(cacheService.getOrganizations).mockReturnValue([mockOrganization]);
    vi.mocked(apiClient.suggestBreeds).mockResolvedValue([
      { name: "Siberian Husky", slug: "siberian-husky", count: 15, matched_synonym: null },
      { name: "Sussex Spaniel", slug: "sussex-spaniel", count: 1, matched_synonym: null },
    ]);

    const handler = getHandler("rescuedogs_search_dogs");
    const result = await handler({ breed: "Husky", query: "Luna" });

    expect(result.isError).toBe(true);
    expect(result.content[0]!.text).toContain("closest: Siberian Husky, Sussex Spaniel");
  });

  it.each([
    ["is not listed", () => Promise.resolve([])],
    ["can't be looked up", () => Promise.reject(new Error("Server error"))],
  ])("combines a query with a breed that %s", async (_, suggest) => {
    vi.mocked(cacheService.getOrganizations).mockReturnValue([mockOrganization]);
    vi.mocked(apiClient.suggestBreeds).mockImplementation(suggest);
    vi.mocked(apiClient.searchDogs).mockResolvedValue([mockDog]);

    const handler = getHandler("rescuedogs_search_dogs");
    const result = await handler({ breed: "Labrador Retriever Cross", query: "Bonnie" });

    expect(result.isError).toBeUndefined();
    expect(apiClient.searchDogs).toHaveBeenCalledWith(
      expect.objectContaining({ breed: "Labrador Retriever Cross", search: "Bonnie" })
    );
  });

  it("asks for one breed when an ambiguous breed comes with a query", async () => {
    vi.mocked(cacheService.getOrganizations).mockReturnValue([mockOrganization]);
    vi.mocked(apiClient.suggestBreeds).mockResolvedValue([
      { name: "German Shepherd Dog", slug: "german-shepherd-dog", count: 59, matched_synonym: null },
      { name: "Dutch Shepherd", slug: "dutch-shepherd", count: 1, matched_synonym: null },
    ]);

    const handler = getHandler("rescuedogs_search_dogs");
    const result = await handler({ breed: "Shepherd", query: "Rex" });

    expect(result.isError).toBe(true);
    expect(result.content[0]!.text).toContain("German Shepherd Dog, Dutch Shepherd");
    expect(apiClient.searchDogs).not.toHaveBeenCalled();
  });

  it("filters by where the dog is and reports the total", async () => {
    vi.mocked(apiClient.searchDogs).mockResolvedValue([
      { ...mockDog, properties: { location_country: "UK" }, created_at: "2026-12-24T15:22:13.6" },
      mockDog2,
    ]);
    vi.mocked(apiClient.getFilterCounts).mockResolvedValue({ ...mockFilterCounts, total: 568 });

    const handler = getHandler("rescuedogs_search_dogs");
    const result = await handler({ location_country: "gb", limit: 1, offset: 3 });

    const filters = expect.objectContaining({ location_country: "UK" });
    expect(apiClient.searchDogs).toHaveBeenCalledWith(filters);
    // Optional, so it may not hold up the search
    expect(apiClient.getFilterCounts).toHaveBeenCalledWith(filters, true);
    expect(result.structuredContent).toMatchObject({
      total: 568,
      has_more: true,
      dogs: [{ location_country: "UK", listed_on: "2026-12-24" }],
    });
    expect(result.content[0]!.text).toContain("Showing 4-4 of 568.");
    expect(result.content[0]!.text).toContain("**Currently in:** UK");
  });

  it("knows a full last page is the last", async () => {
    vi.mocked(apiClient.searchDogs).mockResolvedValue([mockDog, mockDog2]);
    vi.mocked(apiClient.getFilterCounts).mockResolvedValue({ ...mockFilterCounts, total: 2 });

    const result = await getHandler("rescuedogs_search_dogs")({ limit: 2 });

    expect(result.structuredContent).toMatchObject({ has_more: false });
  });

  // The counts are cached for minutes, so they can disagree with the page
  it.each([
    { counted: 2, offset: 0, dogs: 3, total: 3, has_more: true },
    { counted: 9, offset: 0, dogs: 3, total: 9, has_more: true },
    { counted: 9, offset: 2, dogs: 2, total: 4, has_more: false },
    { counted: 9, offset: 4, dogs: 1, total: 5, has_more: false },
    { counted: 9, offset: 20, dogs: 0, total: 9, has_more: false },
    { counted: 9, offset: 0, dogs: 0, total: 0, has_more: false },
  ])("trusts the page over old counts: $dogs dogs at $offset of $counted", async (c) => {
    vi.mocked(apiClient.searchDogs).mockResolvedValue([mockDog, mockDog2, mockDog].slice(0, c.dogs));
    vi.mocked(apiClient.getFilterCounts).mockResolvedValue({ ...mockFilterCounts, total: c.counted });

    const result = await getHandler("rescuedogs_search_dogs")({ limit: 2, offset: c.offset });

    // One more than the limit is fetched, to see if there is a next page
    expect(apiClient.searchDogs).toHaveBeenCalledWith(expect.objectContaining({ limit: 3 }));
    expect(result.structuredContent).toMatchObject({
      total: c.total,
      has_more: c.has_more,
      count: Math.min(c.dogs, 2),
    });
  });

  it("still searches when the total or the organizations fail, and says so", async () => {
    vi.mocked(cacheService.getOrganizations).mockReturnValue(undefined);
    vi.mocked(apiClient.getOrganizations).mockRejectedValue(new Error("down"));
    vi.mocked(apiClient.getFilterCounts).mockRejectedValue(new Error("down"));
    vi.mocked(apiClient.searchDogs).mockResolvedValue([mockDog, mockDog2]);

    const result = await getHandler("rescuedogs_search_dogs")({ query: "Luna", limit: 1 });

    expect(result.structuredContent).toMatchObject({ count: 1, has_more: true });
    expect(result.structuredContent).not.toHaveProperty("total");
    // The query may be the name of a rescue
    expect(result.structuredContent!.note).toContain("Rescue names could not be checked");
    expect(result.content[0]!.text).toContain("Rescue names could not be checked");
  });

  // "Dogs Trust" with a partial breed works once the rescues are known
  it("says that rescue names weren't checked when that may be why it fails", async () => {
    vi.mocked(cacheService.getOrganizations).mockReturnValue(undefined);
    vi.mocked(apiClient.getOrganizations).mockRejectedValue(new Error("down"));
    vi.mocked(apiClient.suggestBreeds).mockResolvedValue([
      { name: "Labrador Retriever", slug: "labrador-retriever", count: 39, matched_synonym: null },
    ]);

    const handler = getHandler("rescuedogs_search_dogs");
    const result = await handler({ query: "Dogs Trust", breed: "Labrador" });

    expect(result.isError).toBe(true);
    expect(result.content[0]!.text).toContain("Rescue names could not be checked");
    expect(result.content[0]!.text).toContain("Set breed to a listed name");
  });

  it("does not count when the page shows every match", async () => {
    vi.mocked(apiClient.searchDogs).mockResolvedValue([mockDog, mockDog2]);

    const result = await getHandler("rescuedogs_search_dogs")({ limit: 2 });

    expect(result.structuredContent).toMatchObject({ total: 2, has_more: false });
    expect(apiClient.getFilterCounts).not.toHaveBeenCalled();
  });

  it("does not wait long for a slow total", async () => {
    vi.mocked(apiClient.searchDogs).mockResolvedValue([mockDog, mockDog2]);
    vi.mocked(apiClient.getFilterCounts).mockReturnValue(new Promise(() => {}));

    const started = Date.now();
    const result = await getHandler("rescuedogs_search_dogs")({ limit: 1 });

    expect(Date.now() - started).toBeLessThan(4000);
    expect(result.structuredContent).toMatchObject({ count: 1, has_more: true });
  });

  it('maps age_category "puppy" to "Puppy"', async () => {
    vi.mocked(apiClient.searchDogs).mockResolvedValue([]);

    const handler = getHandler("rescuedogs_search_dogs");
    await handler({ age_category: "puppy" });

    expect(apiClient.searchDogs).toHaveBeenCalledWith(
      expect.objectContaining({ age_category: "Puppy" })
    );
  });

  // The API folded Tiny into Small; a Tiny filter alone matched 8 dogs
  it('searches "Tiny" as "Small", the one size scale the API uses', async () => {
    vi.mocked(apiClient.searchDogs).mockResolvedValue([]);

    const handler = getHandler("rescuedogs_search_dogs");
    await handler({ size: "Tiny" });

    expect(apiClient.searchDogs).toHaveBeenCalledWith(
      expect.objectContaining({ standardized_size: "Small" })
    );
  });

  // Markdown and filter counts label XLarge as Giant, so the model may send it
  it('searches "Giant" as "XLarge"', async () => {
    vi.mocked(apiClient.searchDogs).mockResolvedValue([]);

    const handler = getHandler("rescuedogs_search_dogs");
    await handler({ size: "Giant" });

    expect(apiClient.searchDogs).toHaveBeenCalledWith(
      expect.objectContaining({ standardized_size: "XLarge" })
    );
  });

  // Filter counts' "High energy" is the band; an exact energy_level=high
  // search would show fewer dogs than that count promised
  it('searches energy_level "high" as the high band, which includes very_high', async () => {
    vi.mocked(apiClient.searchDogs).mockResolvedValue([]);

    const handler = getHandler("rescuedogs_search_dogs");
    await handler({ energy_level: "high" });

    const params = vi.mocked(apiClient.searchDogs).mock.calls[0]![0];
    expect(params.energy).toBe("high");
    expect(params.energy_level).toBeUndefined();
  });

  it('maps sort "waiting_longest" to the API\'s "oldest"', async () => {
    vi.mocked(apiClient.searchDogs).mockResolvedValue([]);

    const handler = getHandler("rescuedogs_search_dogs");
    await handler({ sort: "waiting_longest" });

    expect(apiClient.searchDogs).toHaveBeenCalledWith(
      expect.objectContaining({ sort: "oldest" })
    );
  });

  it('maps sort "youngest" to "age-asc"', async () => {
    vi.mocked(apiClient.searchDogs).mockResolvedValue([]);

    const handler = getHandler("rescuedogs_search_dogs");
    await handler({ sort: "youngest" });

    expect(apiClient.searchDogs).toHaveBeenCalledWith(
      expect.objectContaining({ sort: "age-asc" })
    );
  });

  it('maps sex "male" to "Male"', async () => {
    vi.mocked(apiClient.searchDogs).mockResolvedValue([]);

    const handler = getHandler("rescuedogs_search_dogs");
    await handler({ sex: "male" });

    expect(apiClient.searchDogs).toHaveBeenCalledWith(
      expect.objectContaining({ sex: "Male" })
    );
  });

  it("matches a full org name from cache and adds organization_id", async () => {
    vi.mocked(cacheService.getOrganizations).mockReturnValue([
      mockOrganization,
    ]);
    vi.mocked(apiClient.searchDogs).mockResolvedValue([mockDog]);

    const handler = getHandler("rescuedogs_search_dogs");
    await handler({ query: "Happy Paws Rescue" });

    expect(apiClient.searchDogs).toHaveBeenCalledWith(
      expect.objectContaining({ organization_id: 1 })
    );
  });

  it("matches an org name without its e.V. suffix", async () => {
    vi.mocked(cacheService.getOrganizations).mockReturnValue([
      { ...mockOrganization, id: 12, name: "Daisy Family Rescue e.V." },
    ]);
    vi.mocked(apiClient.searchDogs).mockResolvedValue([mockDog]);

    const handler = getHandler("rescuedogs_search_dogs");
    await handler({ query: "Daisy Family Rescue" });

    expect(apiClient.searchDogs).toHaveBeenCalledWith(
      expect.objectContaining({ organization_id: 12, search: undefined })
    );
  });

  it("matches an org acronym that precedes a parenthetical expansion", async () => {
    vi.mocked(cacheService.getOrganizations).mockReturnValue([
      {
        ...mockOrganization,
        id: 7,
        name: "REAN (Rescuing European Animals in Need)",
      },
    ]);
    vi.mocked(apiClient.searchDogs).mockResolvedValue([mockDog]);

    const handler = getHandler("rescuedogs_search_dogs");
    await handler({ query: "REAN" });

    expect(apiClient.searchDogs).toHaveBeenCalledWith(
      expect.objectContaining({ organization_id: 7, search: undefined })
    );
  });

  it("matches an org name case- and whitespace-insensitively", async () => {
    vi.mocked(cacheService.getOrganizations).mockReturnValue([
      mockOrganization,
    ]);
    vi.mocked(apiClient.searchDogs).mockResolvedValue([mockDog]);

    const handler = getHandler("rescuedogs_search_dogs");
    await handler({ query: "  happy paws rescue " });

    expect(apiClient.searchDogs).toHaveBeenCalledWith(
      expect.objectContaining({ organization_id: 1 })
    );
  });

  // Regression: "Daisy" used to substring-match "Daisy Family Rescue e.V.",
  // drop the query, and return that org's whole roster instead of dogs named Daisy.
  it("does not treat a dog name that appears inside an org name as an org filter", async () => {
    vi.mocked(cacheService.getOrganizations).mockReturnValue([
      { ...mockOrganization, id: 12, name: "Daisy Family Rescue e.V." },
    ]);
    vi.mocked(apiClient.searchDogs).mockResolvedValue([mockDog]);

    const handler = getHandler("rescuedogs_search_dogs");
    await handler({ query: "Daisy" });

    expect(apiClient.searchDogs).toHaveBeenCalledWith(
      expect.objectContaining({
        search: "Daisy",
        organization_id: undefined,
      })
    );
  });

  it("drops the free-text query once it has resolved to an org", async () => {
    vi.mocked(cacheService.getOrganizations).mockReturnValue([
      mockOrganization,
    ]);
    vi.mocked(apiClient.searchDogs).mockResolvedValue([mockDog]);

    const handler = getHandler("rescuedogs_search_dogs");
    await handler({ query: "Happy Paws Rescue" });

    // Searching dog names for the org's name would match nothing
    expect(apiClient.searchDogs).toHaveBeenCalledWith(
      expect.objectContaining({ search: undefined, organization_id: 1 })
    );
  });

  it("fetches orgs on cache miss, caches, then matches", async () => {
    vi.mocked(cacheService.getOrganizations).mockReturnValue(undefined);
    vi.mocked(apiClient.getOrganizations).mockResolvedValue([
      mockOrganization,
    ]);
    vi.mocked(apiClient.searchDogs).mockResolvedValue([mockDog]);

    const handler = getHandler("rescuedogs_search_dogs");
    await handler({ query: "Happy Paws Rescue" });

    expect(apiClient.getOrganizations).toHaveBeenCalledWith({
      active_only: true,
    });
    expect(cacheService.setOrganizations).toHaveBeenCalled();
    expect(apiClient.searchDogs).toHaveBeenCalledWith(
      expect.objectContaining({ organization_id: 1 })
    );
  });

  it('normalizes adoptable_to_country "GB" to "UK"', async () => {
    vi.mocked(apiClient.searchDogs).mockResolvedValue([]);

    const handler = getHandler("rescuedogs_search_dogs");
    await handler({ adoptable_to_country: "GB" });

    expect(apiClient.searchDogs).toHaveBeenCalledWith(
      expect.objectContaining({ available_to_country: "UK" })
    );
  });

  it("continues without enhanced data on failure", async () => {
    vi.mocked(apiClient.searchDogs).mockResolvedValue([mockDog]);

    const handler = getHandler("rescuedogs_search_dogs");
    const result = await handler({});

    expect(result.isError).toBeUndefined();
    expect(result.content[0]!.text).toContain("Buddy");
  });

  it("calls fetchDogImages when include_images is true", async () => {
    vi.mocked(apiClient.searchDogs).mockResolvedValue([mockDog, mockDog2]);
    vi.mocked(fetchDogImages).mockResolvedValue([mockImageContent, null]);

    const handler = getHandler("rescuedogs_search_dogs");
    const result = await handler({ include_images: true });

    expect(fetchDogImages).toHaveBeenCalledWith(
      [mockDog.primary_image_url, mockDog2.primary_image_url],
      "thumbnail"
    );
    // Should have text + image label + image for first dog
    expect(result.content.length).toBeGreaterThan(1);
  });

  it('returns "No Dogs Found" message for empty results', async () => {
    vi.mocked(apiClient.searchDogs).mockResolvedValue([]);

    const handler = getHandler("rescuedogs_search_dogs");
    const result = await handler({});

    expect(result.content[0]!.text).toContain("No Dogs Found");
  });

  it("returns JSON format with count, dogs, and has_more", async () => {
    vi.mocked(apiClient.searchDogs).mockResolvedValue([mockDog, mockDog2]);

    const handler = getHandler("rescuedogs_search_dogs");
    const result = await handler({ response_format: "json" });

    const parsed = JSON.parse(result.content[0]!.text!);
    expect(parsed.count).toBe(2);
    expect(parsed.dogs).toHaveLength(2);
    expect(parsed.dogs[0].profile.tagline).toBe("Your new best friend!");
    expect(parsed.dogs[0]).not.toHaveProperty("last_scraped_at");
    expect(parsed).toHaveProperty("has_more");
  });

  it("forwards pagination params to API and formatter", async () => {
    vi.mocked(apiClient.searchDogs).mockResolvedValue([mockDog]);

    const handler = getHandler("rescuedogs_search_dogs");
    const result = await handler({ offset: 10, limit: 5 });

    expect(apiClient.searchDogs).toHaveBeenCalledWith(
      expect.objectContaining({ offset: 10, limit: 6 })
    );
    // Markdown should show pagination info
    expect(result.content[0]!.text).toContain("Showing 11-11");
  });

  it("returns isError on API failure", async () => {
    vi.mocked(apiClient.searchDogs).mockRejectedValue(
      new Error("Server error")
    );

    const handler = getHandler("rescuedogs_search_dogs");
    const result = await handler({});

    expect(result.isError).toBe(true);
    expect(result.content[0]!.text).toContain("Server error");
  });
});
