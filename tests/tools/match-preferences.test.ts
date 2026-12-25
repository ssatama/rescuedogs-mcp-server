import { describe, it, expect, beforeEach, vi } from "vitest";
import { createMockServer } from "../helpers/mock-server.js";
import { mockDog, mockDog2, mockImageContent } from "../fixtures/dogs.js";

vi.mock("../../src/services/api-client.js", () => ({
  apiClient: {
    searchDogs: vi.fn(),
  },
}));

vi.mock("../../src/services/image-service.js", () => ({
  fetchDogImages: vi.fn(),
}));

import { apiClient } from "../../src/services/api-client.js";
import { fetchDogImages } from "../../src/services/image-service.js";
import { registerMatchPreferencesTool } from "../../src/tools/match-preferences.js";

// Dogs known to suit an apartment
const suitsApartment = (dog: typeof mockDog) => ({
  ...dog,
  dog_profiler_data: {
    ...dog.dog_profiler_data,
    home_type: "apartment_ok" as const,
    confidence_scores: { home_type: 0.9 },
  },
});
const sure = suitsApartment(mockDog);
const sure2 = suitsApartment(mockDog2);

const baseInput = {
  living_situation: "apartment",
  activity_level: "moderate",
  experience: "first_time",
};

describe("rescuedogs_match_preferences handler", () => {
  let getHandler: ReturnType<typeof createMockServer>["getHandler"];

  beforeEach(() => {
    vi.clearAllMocks();
    const { server, getHandler: gh } = createMockServer();
    getHandler = gh;
    registerMatchPreferencesTool(server);
  });

  const searches = () => vi.mocked(apiClient.searchDogs).mock.calls.map(([params]) => params);
  const structuredDogs = (result: { structuredContent?: Record<string, unknown> }) =>
    result.structuredContent!.dogs as Array<{ slug: string; match_notes?: string[] }>;

  it("searches the best fit first and stops once the limit is met", async () => {
    vi.mocked(apiClient.searchDogs).mockResolvedValue([sure]);

    const handler = getHandler("rescuedogs_match_preferences");
    const result = await handler({ ...baseInput, limit: 1 });

    expect(searches()).toEqual([
      expect.objectContaining({
        home_type: "apartment_ok",
        energy_level: "medium",
        experience_level: "first_time_ok",
      }),
    ]);
    expect(structuredDogs(result)[0]).not.toHaveProperty("match_notes");
  });

  // Regression: each answer was an exact filter, and this example from the
  // README matched no dog at all
  it("follows with the closest dogs, noting what differs", async () => {
    vi.mocked(apiClient.searchDogs).mockImplementation(async (params) =>
      params.home_type === "house_preferred" && params.energy_level === "low" ? [mockDog2] : []
    );

    const handler = getHandler("rescuedogs_match_preferences");
    const result = await handler(baseInput);

    expect(searches().map((p) => [p.home_type, p.energy_level])).toEqual([
      ["apartment_ok", "medium"],
      ["apartment_ok", "low"],
      ["house_preferred", "medium"],
      ["house_preferred", "low"],
    ]);
    const [dog] = structuredDogs(result);
    expect(dog!.match_notes).toHaveLength(2);
    expect(result.content[0]!.text).toContain("**Not a full match:**");
  });

  // Regression: the API's home_type filter includes guesses, more than half of
  // its apartment_ok dogs, and they came first as full matches
  it("puts dogs whose apartment suitability is a guess after the known ones", async () => {
    const guessed = {
      ...mockDog,
      dog_profiler_data: {
        ...mockDog.dog_profiler_data,
        home_type: "apartment_ok" as const,
        confidence_scores: { home_type: 0.4 },
      },
    };
    vi.mocked(apiClient.searchDogs).mockImplementation(async (params) =>
      params.home_type !== "apartment_ok" ? [] : params.energy_level === "medium" ? [guessed] : [sure2]
    );

    const handler = getHandler("rescuedogs_match_preferences");
    const dogs = structuredDogs(await handler(baseInput));

    expect(dogs.map((d) => d.slug)).toEqual([mockDog2.slug, mockDog.slug]);
    expect(dogs[1]!.match_notes).toEqual(["not known whether an apartment suits"]);
  });

  it("keeps the matches it has when a later search fails", async () => {
    vi.mocked(apiClient.searchDogs)
      .mockResolvedValueOnce([sure])
      .mockRejectedValue(new Error("Rate limited"));

    const handler = getHandler("rescuedogs_match_preferences");
    const result = await handler(baseInput);

    expect(structuredDogs(result)).toHaveLength(1);
    expect(result.structuredContent!.incomplete).toBe(true);
    expect(result.content[0]!.text).toContain("Part of the search failed");
  });

  it("lists a dog once, under its best fit", async () => {
    vi.mocked(apiClient.searchDogs).mockResolvedValue([sure]);

    const handler = getHandler("rescuedogs_match_preferences");
    const result = await handler(baseInput);

    expect(structuredDogs(result)).toHaveLength(1);
    expect(structuredDogs(result)[0]).not.toHaveProperty("match_notes");
  });

  it("does not filter on home type outside an apartment", async () => {
    vi.mocked(apiClient.searchDogs).mockResolvedValue([mockDog]);

    const handler = getHandler("rescuedogs_match_preferences");
    const result = await handler({ ...baseInput, living_situation: "rural" });

    for (const params of searches()) expect(params.home_type).toBeUndefined();
    expect(result.structuredContent!.matched_criteria).not.toHaveProperty("home_type");
  });

  // An active owner suits a very_high dog too; energy_level=high left those out
  it('asks for the "high" energy band when activity_level is "active"', async () => {
    vi.mocked(apiClient.searchDogs).mockResolvedValue([mockDog]);

    const handler = getHandler("rescuedogs_match_preferences");
    await handler({ ...baseInput, activity_level: "active" });

    expect(searches()[0]!.energy).toBe("high");
    expect(searches()[0]!.energy_level).toBeUndefined();
  });

  it("shows owners dogs that need less experience than they have", async () => {
    vi.mocked(apiClient.searchDogs).mockResolvedValue([]);
    const handler = getHandler("rescuedogs_match_preferences");

    await handler({ ...baseInput, experience: "some" });
    expect(new Set(searches().map((p) => p.experience_level))).toEqual(
      new Set(["some_experience", "first_time_ok"])
    );

    vi.mocked(apiClient.searchDogs).mockClear();
    const result = await handler({ ...baseInput, experience: "experienced" });
    for (const params of searches()) expect(params.experience_level).toBeUndefined();
    expect(result.structuredContent!.matched_criteria).not.toHaveProperty("experience_level");
  });

  it("never relaxes experience, household or country", async () => {
    vi.mocked(apiClient.searchDogs).mockResolvedValue([]);

    const handler = getHandler("rescuedogs_match_preferences");
    const result = await handler({
      ...baseInput,
      has_children: true,
      has_other_dogs: true,
      has_cats: true,
      adoptable_to_country: "IE",
    });

    expect(searches().length).toBeGreaterThan(1);
    for (const params of searches()) {
      expect(params).toMatchObject({
        experience_level: "first_time_ok",
        good_with_kids: true,
        good_with_dogs: true,
        good_with_cats: true,
        available_to_country: "IE",
      });
    }
    expect(result.content[0]!.text).toContain("No Dogs Found");
  });

  it("passes compatibility params (has_children → good_with_kids)", async () => {
    vi.mocked(apiClient.searchDogs).mockResolvedValue([mockDog]);

    const handler = getHandler("rescuedogs_match_preferences");
    await handler({ ...baseInput, has_children: true });

    expect(apiClient.searchDogs).toHaveBeenCalledWith(
      expect.objectContaining({ good_with_kids: true })
    );
  });

  it("leaves false compatibility flags out of matched_criteria", async () => {
    vi.mocked(apiClient.searchDogs).mockResolvedValue([mockDog]);

    const handler = getHandler("rescuedogs_match_preferences");
    const result = await handler({
      ...baseInput,
      has_children: false,
      has_cats: true,
      response_format: "json",
    });

    const parsed = JSON.parse(result.content[0]!.text!);
    expect(parsed.matched_criteria).not.toHaveProperty("good_with_kids");
    expect(parsed.matched_criteria.good_with_cats).toBe(true);
  });

  it("returns JSON with matched_criteria including only defined flags", async () => {
    vi.mocked(apiClient.searchDogs).mockResolvedValue([mockDog]);

    const handler = getHandler("rescuedogs_match_preferences");
    const result = await handler({
      ...baseInput,
      has_children: true,
      response_format: "json",
    });

    const parsed = JSON.parse(result.content[0]!.text!);
    expect(parsed.matched_criteria.good_with_kids).toBe(true);
    expect(parsed.matched_criteria).not.toHaveProperty("good_with_dogs");
    expect(parsed.matched_criteria).not.toHaveProperty("good_with_cats");
  });

  it('returns markdown with "Your Profile" section', async () => {
    vi.mocked(apiClient.searchDogs).mockResolvedValue([mockDog]);

    const handler = getHandler("rescuedogs_match_preferences");
    const result = await handler(baseInput);

    const text = result.content[0]!.text!;
    expect(text).toContain("Dogs Matching Your Preferences");
    expect(text).toContain("Your Profile");
    expect(text).toContain("apartment");
  });

  it('normalizes adoptable_to_country "GB" to "UK"', async () => {
    vi.mocked(apiClient.searchDogs).mockResolvedValue([]);

    const handler = getHandler("rescuedogs_match_preferences");
    await handler({ ...baseInput, adoptable_to_country: "GB" });

    expect(apiClient.searchDogs).toHaveBeenCalledWith(
      expect.objectContaining({ available_to_country: "UK" })
    );
  });

  it("includes images when include_images is true", async () => {
    vi.mocked(apiClient.searchDogs).mockResolvedValue([mockDog]);
    vi.mocked(fetchDogImages).mockResolvedValue([mockImageContent]);

    const handler = getHandler("rescuedogs_match_preferences");
    const result = await handler({ ...baseInput, include_images: true });

    expect(fetchDogImages).toHaveBeenCalledWith(
      [mockDog.primary_image_url],
      "thumbnail"
    );
    expect(result.content.some((c) => c.type === "image")).toBe(true);
  });

  it("returns isError when required fields are missing (Zod validation)", async () => {
    const handler = getHandler("rescuedogs_match_preferences");
    const result = await handler({});

    expect(result.isError).toBe(true);
  });
});
