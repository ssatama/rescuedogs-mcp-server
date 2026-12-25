import { describe, it, expect, beforeEach, vi } from "vitest";
import { createMockServer } from "../helpers/mock-server.js";
import { mockDog as highEnergyDog, mockDog2, mockImageContent } from "../fixtures/dogs.js";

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

const withEnergy = (dog: typeof mockDog2, energy_level: string, confidence = 0.9) =>
  ({
    ...dog,
    dog_profiler_data: {
      ...dog.dog_profiler_data,
      energy_level,
      confidence_scores: { energy_level: confidence },
    },
  }) as typeof mockDog2;
const mockDog = withEnergy(highEnergyDog, "medium");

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

  it("puts a dog known to suit an apartment first, without notes", async () => {
    vi.mocked(apiClient.searchDogs).mockImplementation(async (params) =>
      params.home_type === "apartment_ok" ? [sure] : [mockDog2]
    );

    const handler = getHandler("rescuedogs_match_preferences");
    const dogs = structuredDogs(await handler(baseInput));

    expect(dogs.map((d) => d.slug)).toEqual([mockDog.slug, mockDog2.slug]);
    expect(dogs[0]).not.toHaveProperty("match_notes");
  });

  // Regression: every guessed apartment dog came before any house_preferred
  // one, however much better its energy
  it("ranks both home types together", async () => {
    vi.mocked(apiClient.searchDogs).mockImplementation(async (params) =>
      params.home_type === "apartment_ok" ? [withEnergy(mockDog, "medium", 0.2)] : [mockDog2]
    );

    const handler = getHandler("rescuedogs_match_preferences");
    const dogs = structuredDogs(await handler(baseInput));

    expect(dogs.map((d) => d.slug)).toEqual([mockDog2.slug, mockDog.slug]);
  });

  // Regression: each answer was an exact filter, and this example from the
  // README matched no dog at all
  it("follows with the closest dogs, noting what differs", async () => {
    const dog = withEnergy(mockDog2, "low");
    dog.dog_profiler_data!.home_type = "house_preferred";
    vi.mocked(apiClient.searchDogs).mockImplementation(async (params) =>
      params.home_type === "house_preferred" && params.energy_level === "low" ? [dog] : []
    );

    const handler = getHandler("rescuedogs_match_preferences");
    const result = await handler({ ...baseInput, experience: "experienced" });

    expect(searches().map((p) => [p.home_type, p.energy_level])).toEqual([
      ["apartment_ok", undefined],
      ["house_preferred", "medium"],
      ["house_preferred", "low"],
      ["house_preferred", undefined],
    ]);
    expect(structuredDogs(result)[0]!.match_notes).toEqual([
      "low energy rather than medium",
      "a house is preferred over an apartment",
    ]);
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
      params.home_type === "apartment_ok" ? [guessed, sure2] : []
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

  // Regression: the energy filter leaves out dogs with no known level, over a
  // third of them, so they could never match
  it("ends with dogs whose energy level isn't known", async () => {
    const guessed = withEnergy(mockDog, "medium", 0.3);
    const unsuitable = withEnergy(mockDog2, "very_high", 0.9);
    vi.mocked(apiClient.searchDogs).mockImplementation(async (params) =>
      params.energy_level ? [] : [unsuitable, guessed]
    );

    const handler = getHandler("rescuedogs_match_preferences");
    const dogs = structuredDogs(await handler({ ...baseInput, living_situation: "rural" }));

    expect(dogs.map((d) => d.slug)).toEqual([mockDog.slug]);
    expect(dogs[0]!.match_notes).toEqual(["energy level not known"]);
  });

  // Regression: most dogs the good_with_kids filter returns are recorded as
  // good with older children only, and nothing said so
  it("notes a qualified yes to children, after dogs with a plain one", async () => {
    const withChildren = (dog: typeof mockDog, good_with_children: "yes" | "older_children") => ({
      ...dog,
      dog_profiler_data: { ...dog.dog_profiler_data, good_with_children, confidence_scores: {} },
    });
    vi.mocked(apiClient.searchDogs).mockImplementation(async () => [
      withChildren(mockDog, "older_children"),
      withChildren(mockDog2, "yes"),
    ]);

    const handler = getHandler("rescuedogs_match_preferences");
    const input = { ...baseInput, living_situation: "rural", experience: "experienced", has_children: true };
    const dogs = structuredDogs(await handler(input));

    // A wide page, as the API can't put the plain yes first
    expect(searches()[0]).toMatchObject({ energy_level: "medium", limit: 250 });
    expect(dogs.map((d) => d.slug)).toEqual([mockDog2.slug, mockDog.slug]);
    expect(dogs[0]).not.toHaveProperty("match_notes");
    expect(dogs[1]!.match_notes).toEqual([expect.stringMatching(/^children: older children/)]);
  });

  it("keeps what one search found when another beside it fails", async () => {
    vi.mocked(apiClient.searchDogs).mockImplementation(async (params) => {
      if (params.experience_level === "first_time_ok") throw new Error("Rate limited");
      return [mockDog];
    });

    const handler = getHandler("rescuedogs_match_preferences");
    const result = await handler({ ...baseInput, living_situation: "rural", experience: "some" });

    expect(structuredDogs(result)).toHaveLength(1);
    expect(result.structuredContent!.incomplete).toBe(true);
  });

  // Regression: the "high" band returns very_high dogs too, which read "very
  // high energy rather than very high" when the very_high search had failed
  it("judges energy by the dog, not by the search that found it", async () => {
    vi.mocked(apiClient.searchDogs).mockImplementation(async (params) => {
      if (params.energy_level === "very_high") throw new Error("Rate limited");
      return params.energy === "high"
        ? [withEnergy(mockDog, "high"), withEnergy(mockDog2, "very_high")]
        : [];
    });

    const handler = getHandler("rescuedogs_match_preferences");
    const input = {
      living_situation: "rural",
      activity_level: "very_active",
      experience: "experienced",
    };
    const dogs = structuredDogs(await handler(input));

    expect(dogs.map((d) => d.match_notes)).toEqual([
      undefined,
      ["high energy rather than very high"],
    ]);
  });

  it("puts the right energy with older children only before an unknown energy", async () => {
    const older = withEnergy(mockDog, "medium");
    older.dog_profiler_data!.good_with_children = "older_children";
    const unknown = withEnergy(mockDog2, "medium", 0.2);
    unknown.dog_profiler_data!.good_with_children = "yes";
    vi.mocked(apiClient.searchDogs).mockImplementation(async () => [unknown, older]);

    const handler = getHandler("rescuedogs_match_preferences");
    const input = { ...baseInput, living_situation: "rural", has_children: true };
    const dogs = structuredDogs(await handler(input));

    expect(dogs.map((d) => d.slug)).toEqual([mockDog.slug, mockDog2.slug]);
  });

  // Regression: good_with_dogs returned a dog that "cannot live with other pets"
  it("leaves out dogs not known to suit the household", async () => {
    const unknown = withEnergy(mockDog, "medium");
    unknown.dog_profiler_data!.good_with_dogs = "unknown";
    vi.mocked(apiClient.searchDogs).mockResolvedValue([unknown]);

    const handler = getHandler("rescuedogs_match_preferences");
    const result = await handler({ ...baseInput, has_other_dogs: true });

    expect(structuredDogs(result)).toEqual([]);
  });

  it("leaves out dogs that need a yard for an apartment only", async () => {
    const needsYard = withEnergy(mockDog2, "medium");
    needsYard.dog_profiler_data!.yard_required = true;
    vi.mocked(apiClient.searchDogs).mockResolvedValue([needsYard]);

    const handler = getHandler("rescuedogs_match_preferences");

    expect(structuredDogs(await handler(baseInput))).toEqual([]);
    const rural = await handler({ ...baseInput, living_situation: "rural" });
    expect(structuredDogs(rural)).toHaveLength(1);
  });

  it("shows house_preferred dogs when an apartment search fails", async () => {
    vi.mocked(apiClient.searchDogs).mockImplementation(async (params) => {
      if (params.home_type === "house_preferred") return [mockDog];
      if (params.experience_level === "first_time_ok") throw new Error("Request timeout");
      return [];
    });

    const handler = getHandler("rescuedogs_match_preferences");
    const result = await handler({ ...baseInput, experience: "some" });

    expect(structuredDogs(result)).toHaveLength(1);
    expect(result.structuredContent!.incomplete).toBe(true);
  });

  it("retries only a search that no other can cover for", async () => {
    vi.mocked(apiClient.searchDogs).mockResolvedValue([mockDog]);
    const quick = () => vi.mocked(apiClient.searchDogs).mock.calls.map(([, flag]) => flag);

    const handler = getHandler("rescuedogs_match_preferences");
    await handler({ ...baseInput, living_situation: "rural" });
    expect(quick()).toEqual([false]);

    vi.mocked(apiClient.searchDogs).mockClear();
    await handler(baseInput);
    expect(quick()).toEqual([true, true]);
  });

  it("reports the error when every search fails", async () => {
    vi.mocked(apiClient.searchDogs).mockRejectedValue(new Error("Rate limited"));

    const handler = getHandler("rescuedogs_match_preferences");
    const result = await handler(baseInput);

    expect(result.isError).toBe(true);
    expect(result.content[0]!.text).toContain("Rate limited");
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
    expect(result.structuredContent!.matched_criteria).toMatchObject({ home_type: "any" });
  });

  // An active owner suits a very_high dog too; energy_level=high left those out
  it('asks for the "high" energy band when activity_level is "active"', async () => {
    vi.mocked(apiClient.searchDogs).mockResolvedValue([mockDog]);

    const handler = getHandler("rescuedogs_match_preferences");
    await handler({ ...baseInput, living_situation: "rural", activity_level: "active", experience: "experienced" });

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
    expect(result.structuredContent!.matched_criteria).toMatchObject({ experience_level: "any" });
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
      expect.objectContaining({ good_with_kids: true }),
      true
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
      expect.objectContaining({ available_to_country: "UK" }),
      true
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
