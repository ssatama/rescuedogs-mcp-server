import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("../../src/services/api-client.js", () => ({
  apiClient: { suggestBreeds: vi.fn() },
}));

import { apiClient } from "../../src/services/api-client.js";
import { cacheService } from "../../src/services/cache-service.js";
import { resolveBreed } from "../../src/services/breed-resolver.js";

const suggestion = (name: string, matched_synonym: string | null = null) => ({
  name,
  slug: name.toLowerCase().replace(/ /g, "-"),
  count: 5,
  matched_synonym,
});

describe("resolveBreed", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    cacheService.flush();
  });

  // Regression: "Labrador" matched no dog and "Labrador Retriever" 7 of 39
  it("searches for part of a breed's name, naming the breed", async () => {
    vi.mocked(apiClient.suggestBreeds).mockResolvedValue([suggestion("Labrador Retriever")]);

    const { match, filter } = await resolveBreed("Labrador");

    expect(filter).toEqual({ search: "Labrador" });
    expect(match).toMatchObject({ requested: "Labrador", similar: ["Labrador Retriever"] });
    expect(match.matched).toBeUndefined();
    expect(match.note).toContain("part of: Labrador Retriever.");
  });

  it("prefers the exact breed and names the ones left out", async () => {
    vi.mocked(apiClient.suggestBreeds).mockResolvedValue([
      suggestion("Collie"),
      suggestion("Border Collie"),
    ]);

    const { match, filter } = await resolveBreed("collie");

    expect(filter).toEqual({ primary_breed: "Collie" });
    expect(match.similar).toEqual(["Border Collie"]);
    expect(match.note).toBe(
      "Not included, listed as separate breeds: Border Collie."
    );
  });

  it("matches a name typed without its accents", async () => {
    vi.mocked(apiClient.suggestBreeds).mockResolvedValue([
      suggestion("Podenco"),
      suggestion("Galgo Español"),
    ]);

    const { filter } = await resolveBreed("galgo espanol");

    expect(filter).toEqual({ primary_breed: "Galgo Español" });
  });

  it("takes an exact synonym among several suggestions", async () => {
    vi.mocked(apiClient.suggestBreeds).mockResolvedValue([
      suggestion("Staffordshire Bull Terrier", "staffy"),
      suggestion("American Staffordshire Terrier"),
    ]);

    const { filter } = await resolveBreed("Staffy");

    expect(filter).toEqual({ primary_breed: "Staffordshire Bull Terrier" });
  });

  it("falls back to a text search when several breeds fit", async () => {
    vi.mocked(apiClient.suggestBreeds).mockResolvedValue([
      suggestion("German Shepherd Dog"),
      suggestion("Dutch Shepherd"),
    ]);

    const { match, filter } = await resolveBreed("Shepherd");

    expect(filter).toEqual({ search: "Shepherd" });
    expect(match.matched).toBeUndefined();
    expect(match.note).toContain("German Shepherd Dog, Dutch Shepherd");
  });

  it("keeps the rescue's own wording when no listed breed fits", async () => {
    vi.mocked(apiClient.suggestBreeds).mockResolvedValue([]);

    const { match, filter } = await resolveBreed("Podenco x Galgo Español");

    expect(filter).toEqual({ search: "Podenco x Galgo Español" });
    expect(match.note).toContain("is not a listed breed");
  });

  it("searches the breed named so, not one with such a synonym", async () => {
    vi.mocked(apiClient.suggestBreeds).mockResolvedValue([
      suggestion("Cocker Spaniel"),
      suggestion("Cockapoo", "cockerpoo"),
    ]);

    const { match, filter } = await resolveBreed("Cocker");

    expect(filter).toEqual({ search: "Cocker" });
    expect(match.note).toContain("part of: Cocker Spaniel.");
  });

  it("searches the breeds named so even when a synonym fits another", async () => {
    vi.mocked(apiClient.suggestBreeds).mockResolvedValue([
      suggestion("German Shepherd Dog"),
      suggestion("Belgian Shepherd Dog"),
      suggestion("Anatolian Shepherd", "anatolian shepherd dog"),
    ]);

    const { match, filter } = await resolveBreed("shepherd dog");

    expect(filter).toEqual({ search: "Shepherd Dog" });
    expect(match.note).toContain("part of: German Shepherd Dog, Belgian Shepherd Dog.");
  });

  // Regression: with its own dogs adopted, a breed must not turn into another
  it("does not claim a match for a breed that only ends another's name", async () => {
    vi.mocked(apiClient.suggestBreeds).mockResolvedValue([
      suggestion("Staffordshire Bull Terrier"),
    ]);

    const { match, filter } = await resolveBreed("Bull Terrier");

    expect(filter).toEqual({ search: "Bull Terrier" });
    expect(match.matched).toBeUndefined();
    expect(match.note).toContain("not a listed breed by itself");
  });

  it("does not take a breed for another that starts with the same letters", async () => {
    vi.mocked(apiClient.suggestBreeds).mockResolvedValue([suggestion("Puggle")]);

    const { match, filter } = await resolveBreed("Pug");

    expect(filter).toEqual({ search: "Pug" });
    expect(match.matched).toBeUndefined();
  });

  it("keeps to the rescue's wording when a query takes the text search", async () => {
    vi.mocked(apiClient.suggestBreeds).mockResolvedValue([]);

    const { match, filter } = await resolveBreed("Labrador Retriever Cross", true);

    expect(filter).toEqual({ breed: "Labrador Retriever Cross" });
    expect(match.note).toContain("exactly that wording");
  });

  it("does not apply part of a synonym", async () => {
    vi.mocked(apiClient.suggestBreeds).mockResolvedValue([
      suggestion("Cane Corso", "italian corso dog"),
    ]);

    const { match, filter } = await resolveBreed("Italian");

    expect(filter).toEqual({ search: "Italian" });
    expect(match.similar).toEqual(["Cane Corso"]);
  });

  // Regression: the API's text search knows no hyphens or accents, so the text
  // as typed found nothing
  it.each([
    ["shepherd-dog", "German Shepherd Dog", "Shepherd Dog"],
    ["Espanol", "Galgo Español", "Español"],
    ["coated retriever", "Flat-Coated Retriever", "Coated Retriever"],
    ["Espan", "Galgo Español", "Españ"],
  ])("searches for %s as %s spells it", async (typed, listed, search) => {
    vi.mocked(apiClient.suggestBreeds).mockResolvedValue([suggestion(listed)]);

    const { filter } = await resolveBreed(typed);

    expect(filter).toEqual({ search });
  });

  // Regression: the list of terriers read as complete without the Westie
  it("says when the API's cap may have cut the similar breeds", async () => {
    const names = ["Terrier", ...Array.from({ length: 9 }, (_, i) => `Terrier ${i}`)];
    vi.mocked(apiClient.suggestBreeds).mockResolvedValue(names.map((n) => suggestion(n)));
    expect((await resolveBreed("Terrier")).match.note).toContain("There may be more");

    cacheService.flush();
    vi.mocked(apiClient.suggestBreeds).mockResolvedValue(names.slice(0, 9).map((n) => suggestion(n)));
    expect((await resolveBreed("Terrier")).match.note).not.toContain("There may be more");
  });

  // The API's closest guess can be another breed altogether
  it.each([
    ["Australian Shepherd", ["Anatolian Shepherd"]],
    ["retreiver", ["Labrador Retriever", "Golden Retriever"]],
    ["Spaniel x Cavalier King Charles Spaniel", ["Cavalier King Charles Spaniel"]],
    ["poodle mix", ["Miniature Poodle"]],
  ])("offers but does not apply the guesses for %s", async (typed, guesses) => {
    vi.mocked(apiClient.suggestBreeds).mockResolvedValue(guesses.map((g) => suggestion(g)));

    const { match, filter } = await resolveBreed(typed);

    expect(filter).toEqual({ search: typed });
    expect(match.matched).toBeUndefined();
    expect(match.similar).toEqual(guesses);
    expect(match.note).toContain(`Did you mean: ${guesses.join(", ")}?`);
  });

  it("uses a text search, uncached, when suggestions are unavailable", async () => {
    vi.mocked(apiClient.suggestBreeds).mockRejectedValue(new Error("Server error"));

    const { match, filter } = await resolveBreed("Labrador Retriever");
    await resolveBreed("Labrador Retriever");

    expect(filter).toEqual({ search: "Labrador Retriever" });
    expect(match.matched).toBeUndefined();
    expect(match.note).toContain("can't be looked up right now");
    expect(apiClient.suggestBreeds).toHaveBeenCalledTimes(2);
  });

  it("says nothing when the breed was taken as typed", async () => {
    vi.mocked(apiClient.suggestBreeds).mockResolvedValue([suggestion("Beagle")]);
    expect((await resolveBreed("beagle")).match.note).toBeUndefined();
  });

  it("caches suggestions across spellings of the same breed", async () => {
    vi.mocked(apiClient.suggestBreeds).mockResolvedValue([suggestion("Poodle")]);

    await resolveBreed("Poodle");
    await resolveBreed(" poodle ");

    expect(apiClient.suggestBreeds).toHaveBeenCalledOnce();
  });

  it("asks for nothing when the text has no letters or digits", async () => {
    await resolveBreed("???");
    expect(apiClient.suggestBreeds).not.toHaveBeenCalled();
  });
});
