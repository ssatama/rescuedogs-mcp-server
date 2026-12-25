import { apiClient } from "./api-client.js";
import { cacheService } from "./cache-service.js";
import type { BreedSuggestion } from "../types.js";

/** How a requested breed was read, returned so the caller can see it. */
export interface BreedMatch {
  requested: string;
  /** The listed breed the filter was applied to; absent when none or several fit. */
  matched?: string;
  /** Other listed breeds the text also fits, e.g. "Collie" and Border Collie. */
  similar: string[];
}

/** The API parameters that carry the breed filter. */
interface BreedFilter {
  primary_breed?: string;
  search?: string;
  breed?: string;
}

// Lowercase, accents dropped, punctuation to spaces: as the API compares breeds
function normalizeBreed(value: string): string {
  return value
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

async function suggestBreeds(key: string): Promise<BreedSuggestion[]> {
  const cached = cacheService.getBreedSuggestions<BreedSuggestion[]>(key);
  if (cached) return cached;
  const suggestions = await apiClient.suggestBreeds(key);
  cacheService.setBreedSuggestions(key, suggestions);
  return suggestions;
}

/**
 * Turns the breed a caller typed into the API filter that finds its dogs.
 *
 * The API's `breed` parameter is an exact match on the text the rescue wrote,
 * so "German Shepherd Dog" found 25 of 59 dogs and "Labrador" none. The breed
 * lists count `primary_breed`, and the API's suggestions map what people type
 * (part of a name, a synonym, a typo) to those same names.
 */
export async function resolveBreed(
  requested: string
): Promise<{ match: BreedMatch; filter: BreedFilter }> {
  const key = normalizeBreed(requested);
  const suggestions = key ? await suggestBreeds(key) : [];

  const exact = suggestions.find(
    (s) =>
      normalizeBreed(s.name) === key ||
      (s.matched_synonym != null && normalizeBreed(s.matched_synonym) === key)
  );
  const chosen = exact ?? (suggestions.length === 1 ? suggestions[0] : undefined);
  const similar = suggestions.filter((s) => s !== chosen).map((s) => s.name);

  if (chosen) {
    return {
      match: { requested, matched: chosen.name, similar },
      filter: { primary_breed: chosen.name },
    };
  }
  return {
    match: { requested, similar },
    // Several breeds ("Shepherd"): text search covers them all. None: the
    // rescue's own wording ("Podenco x Galgo Español") may still match exactly.
    filter: similar.length > 0 ? { search: requested } : { breed: requested },
  };
}

/** One line telling the reader how the breed was read, when it isn't obvious. */
export function describeBreedMatch(match: BreedMatch | undefined): string {
  if (!match) return "";
  const { requested, matched, similar } = match;
  const others = similar.join(", ");
  if (matched) {
    const read =
      normalizeBreed(matched) === normalizeBreed(requested)
        ? ""
        : `"${requested}" was read as the breed **${matched}**.`;
    const also = others ? `Not included, listed as separate breeds: ${others}.` : "";
    return [read, also].filter(Boolean).join(" ");
  }
  return others
    ? `"${requested}" fits several breeds, so this is a text search across them: ${others}.`
    : `No listed breed matches "${requested}". Use rescuedogs_list_breeds for the breeds available now.`;
}
