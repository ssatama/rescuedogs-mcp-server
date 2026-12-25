/**
 * Contract tests against the live rescuedogs API.
 *
 * The unit tests mock axios and then assert the URL the client itself built,
 * which is tautological: it let /api/enhanced_animals/* 404 in production
 * while the suite stayed green. These tests make real requests and assert the
 * fields the formatters and tools actually read.
 *
 * Excluded from `npm test` so offline development still works.
 * Run with `npm run test:contract`.
 */
import { describe, it, expect, beforeAll } from "vitest";
import { apiClient } from "../../src/services/api-client.js";
import { findMatches } from "../../src/services/matching.js";
import { resolveBreed } from "../../src/services/breed-resolver.js";
import { BREED_GROUPS } from "../../src/schemas/index.js";
import { COMPATIBILITY_LABELS } from "../../src/services/formatters.js";
import type { Dog } from "../../src/types.js";

const TIMEOUT = 30_000;

const KNOWN_COMPATIBILITY = Object.keys(COMPATIBILITY_LABELS);

describe("live API contract", () => {
  let dogs: Dog[];

  beforeAll(async () => {
    dogs = await apiClient.searchDogs({ limit: 20 });
  }, TIMEOUT);

  it("searchDogs returns dogs with the fields the list formatter reads", () => {
    expect(dogs.length).toBeGreaterThan(0);
    for (const dog of dogs) {
      expect(typeof dog.id).toBe("number");
      expect(typeof dog.slug).toBe("string");
      expect(typeof dog.name).toBe("string");
      expect(typeof dog.adoption_url).toBe("string");
      expect(dog.status).toBe("available");
    }
  });

  it("carries dog_profiler_data inline, which is why the bulk call was dropped", () => {
    const profiled = dogs.filter((d) => d.dog_profiler_data);
    expect(profiled.length / dogs.length).toBeGreaterThan(0.8);
    expect(profiled.some((d) => d.dog_profiler_data?.tagline)).toBe(true);
    expect(profiled.some((d) => d.dog_profiler_data?.description)).toBe(true);
  });

  it(
    "reports only compatibility values the formatter has a label for",
    async () => {
      // "older_children" and "selective" appear in roughly 1 in 75 dogs, and
      // "with_training" (first seen 2026-11-26) in about 1 in 600, so a small
      // page can miss them entirely. Sample deep enough that a new value fails
      // here and gets a proper label, rather than the humanized fallback.
      const pages = await Promise.all(
        [0, 100, 200, 300, 400, 500].map((offset) =>
          apiClient.searchDogs({ limit: 100, offset })
        )
      );
      const values = pages
        .flat()
        .flatMap((d) => [
          d.dog_profiler_data?.good_with_children,
          d.dog_profiler_data?.good_with_dogs,
          d.dog_profiler_data?.good_with_cats,
        ])
        .filter((v): v is NonNullable<typeof v> => v !== null && v !== undefined);

      expect(values.length).toBeGreaterThan(0);
      expect([...new Set(values)].sort()).toEqual(
        expect.arrayContaining(["no", "unknown", "yes"])
      );
      for (const value of values) {
        expect(KNOWN_COMPATIBILITY).toContain(value);
      }
    },
    TIMEOUT
  );

  it(
    "getDogBySlug resolves and returns the same profiler shape",
    async () => {
      const profiled = dogs.find((d) => d.dog_profiler_data?.tagline)!;
      expect(profiled).toBeDefined();

      const dog = await apiClient.getDogBySlug(profiled.slug);
      expect(dog.slug).toBe(profiled.slug);
      expect(typeof dog.adoption_url).toBe("string");

      // The invariant that lets getEnhancedDogData go away: the detail
      // endpoint carries the profiler block inline, same as the list endpoint.
      expect(dog.dog_profiler_data).toBeTruthy();
      expect(dog.dog_profiler_data?.tagline).toBe(profiled.dog_profiler_data?.tagline);
    },
    TIMEOUT
  );

  it(
    "getBreedStats returns qualifying_breeds with counts",
    async () => {
      const stats = await apiClient.getBreedStats();
      expect(Array.isArray(stats.qualifying_breeds)).toBe(true);
      expect(typeof stats.total_dogs).toBe("number");
      // Together, split at 3 dogs, the two lists are (nearly) every breed
      const listed = stats.qualifying_breeds.length + stats.other_breeds!.length;
      expect(listed / stats.unique_breeds).toBeGreaterThan(0.9);
      expect(Math.max(...stats.other_breeds!.map((b) => b.count))).toBeLessThan(3);
    },
    TIMEOUT
  );

  it(
    "searching a listed breed finds the dogs the breed list counts",
    async () => {
      const { qualifying_breeds } = await apiClient.getBreedStats();
      const listed = qualifying_breeds.filter((b) => b.primary_breed !== "Mixed Breed").slice(0, 5);
      expect(listed.length).toBe(5);

      await Promise.all(
        listed.map(async ({ primary_breed, count }) => {
          const { match, filter } = await resolveBreed(primary_breed);
          expect(match.matched).toBe(primary_breed);
          const { total } = await apiClient.getFilterCounts(filter);
          // The two answers are cached apart, so allow for a scrape in between
          expect(total, primary_breed).toBeGreaterThanOrEqual(Math.floor(count * 0.8));
        })
      );
    },
    TIMEOUT
  );

  it(
    "synonyms and partial names find the breed's dogs",
    async () => {
      expect((await resolveBreed("GSD")).match.matched).toBe("German Shepherd Dog");
      for (const [typed, breed] of [
        ["Labrador", "Labrador Retriever"],
        ["Mixed", "Mixed Breed"],
      ] as const) {
        const { match, filter } = await resolveBreed(typed);
        expect(match.similar).toContain(breed);
        const [found, listed] = await Promise.all([
          apiClient.getFilterCounts(filter),
          apiClient.getFilterCounts({ primary_breed: breed }),
        ]);
        expect(found.total, typed).toBeGreaterThanOrEqual(listed.total!);
      }
    },
    TIMEOUT
  );

  it(
    "breed groups are the ones the search schema accepts",
    async () => {
      const { breed_groups } = await apiClient.getBreedStats();
      for (const { name } of breed_groups) {
        expect([...BREED_GROUPS, "Unknown"]).toContain(name);
      }
    },
    TIMEOUT
  );

  it("scores the confidence of profile answers, which hides the guesses", () => {
    const scored = dogs.filter(
      (d) => typeof d.dog_profiler_data?.confidence_scores?.energy_level === "number"
    );
    expect(scored.length / dogs.length).toBeGreaterThan(0.8);
  });

  it(
    "finds dogs for the README's first-time owner in an apartment",
    async () => {
      const { matches } = await findMatches(
        { living_situation: "apartment", activity_level: "moderate", experience: "first_time" },
        { sort: "recommended" },
        5
      );
      expect(matches.length).toBeGreaterThan(0);
      for (const { dog } of matches) {
        expect(dog.dog_profiler_data?.experience_level).toBe("first_time_ok");
        expect(dog.dog_profiler_data?.home_type).not.toBe("house_required");
      }
    },
    TIMEOUT
  );

  it(
    "getStatistics returns totals and country breakdown",
    async () => {
      const stats = await apiClient.getStatistics();
      expect(typeof stats.total_dogs).toBe("number");
      expect(Array.isArray(stats.countries)).toBe(true);
    },
    TIMEOUT
  );

  it(
    "getFilterCounts returns every option list the formatter renders",
    async () => {
      const counts = await apiClient.getFilterCounts();
      for (const key of [
        "size_options",
        "age_options",
        "sex_options",
        "breed_options",
        "organization_options",
        "available_country_options",
      ] as const) {
        expect(Array.isArray(counts[key])).toBe(true);
      }
      expect(typeof counts.total).toBe("number");
      expect(counts.lifestyle?.good_with_kids.count).toEqual(expect.any(Number));
      expect(counts.lifestyle?.energy_high.known).toEqual(expect.any(Number));
    },
    TIMEOUT
  );

  it(
    "an age search returns only dogs with a recorded age",
    async () => {
      const puppies = await apiClient.searchDogs({ age_category: "Puppy", limit: 100 });
      expect(puppies.length).toBeGreaterThan(0);
      for (const dog of puppies) {
        expect(typeof (dog.age_min_months ?? dog.age_max_months)).toBe("number");
      }
    },
    TIMEOUT
  );

  it(
    "the high energy band includes very_high dogs",
    async () => {
      // ~34 very_high dogs sort among hundreds of high ones, so checking only
      // the first page for any very_high dog failed whenever none landed there.
      // Pin one known very_high dog and page its organization's band for it.
      const [target] = await apiClient.searchDogs({
        energy_level: "very_high",
        limit: 1,
      });
      if (!target) throw new Error("live API returned no very_high dogs");
      expect(target.dog_profiler_data?.energy_level).toBe("very_high");

      const PAGE = 100;
      let found = false;
      for (let offset = 0; offset < 10 * PAGE && !found; offset += PAGE) {
        const page = await apiClient.searchDogs({
          energy: "high",
          organization_id: target.organization_id,
          limit: PAGE,
          offset,
        });
        found = page.some((d) => d.id === target.id);
        if (page.length < PAGE) break;
      }
      expect(found, `very_high dog ${target.id} (${target.slug}) missing from energy=high`).toBe(true);

      const band = await apiClient.searchDogs({ energy: "high", limit: PAGE });
      expect(band.length).toBeGreaterThan(0);
      for (const dog of band) {
        expect(["high", "very_high"]).toContain(dog.dog_profiler_data?.energy_level);
      }
    },
    TIMEOUT
  );

  it(
    "getDogBySlug carries the photo gallery",
    async () => {
      const dog = await apiClient.getDogBySlug(dogs[0]!.slug);
      expect(dog.images?.length).toBeGreaterThan(0);
      expect(typeof dog.images![0]!.url).toBe("string");
    },
    TIMEOUT
  );

  it(
    "getOrganizations returns named, identifiable orgs",
    async () => {
      const orgs = await apiClient.getOrganizations({ active_only: true });
      expect(orgs.length).toBeGreaterThan(0);
      for (const org of orgs) {
        expect(typeof org.id).toBe("number");
        expect(typeof org.name).toBe("string");
      }
    },
    TIMEOUT
  );

  it(
    "filter counts total what the same search returns, location included",
    async () => {
      const [location] = (await apiClient.getLocationCounts()).filter((c) => c.count < 300);
      if (!location) throw new Error("no country with fewer than 300 dogs");
      for (const filters of [
        { location_country: location.code },
        { location_country: location.code, energy_level: "medium" },
        { breed_group: "Hound", energy: "high" },
        { experience_level: "first_time_ok", home_type: "apartment_ok" },
      ]) {
        const [found, counts] = await Promise.all([
          apiClient.searchDogs({ ...filters, limit: 1000 }),
          apiClient.getFilterCounts(filters),
        ]);
        expect(counts.total, JSON.stringify(filters)).toBe(found.length);
      }
      const [dog] = await apiClient.searchDogs({ location_country: location.code, limit: 1 });
      expect(dog!.properties.location_country).toBe(location.code);
    },
    TIMEOUT
  );
});
