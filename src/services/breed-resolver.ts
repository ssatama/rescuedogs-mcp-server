import { apiClient } from "./api-client.js";
import { cacheService } from "./cache-service.js";
import type { BreedSuggestion } from "../types.js";

/** How a requested breed was read, returned so the caller can see it. */
export interface BreedMatch {
  requested: string;
  /** The listed breed the filter was applied to; absent when none or several fit. */
  matched?: string;
  /** Other listed breeds it could mean, e.g. Border Collie for "Collie". */
  similar: string[];
  /** For the reader, when the breed wasn't simply taken as typed. */
  note?: string;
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
 * lists count `primary_breed`, and the API's suggestions map part of a name or
 * a synonym to those same names.
 *
 * Suggestions also include guesses at typos. Those are offered, never applied:
 * the closest listed name to "Australian Shepherd" can be Anatolian Shepherd.
 */
export async function resolveBreed(
  requested: string
): Promise<{ match: BreedMatch; filter: BreedFilter }> {
  const key = normalizeBreed(requested);
  let suggestions: BreedSuggestion[];
  try {
    suggestions = key ? await suggestBreeds(key) : [];
  } catch {
    // The search itself may still work, and a full listed name needs no lookup
    return {
      match: {
        requested,
        similar: [],
        note: `Breed lookup is unavailable, so only dogs listed exactly as "${requested}" are included.`,
      },
      filter: { primary_breed: requested.trim() },
    };
  }

  const names = (term: string | null) => term !== null && normalizeBreed(term) === key;
  const startsWord = (term: string | null) =>
    term !== null && ` ${normalizeBreed(term)}`.includes(` ${key}`);

  const partial = suggestions.filter((s) => startsWord(s.name) || startsWord(s.matched_synonym));
  const chosen =
    suggestions.find((s) => names(s.name) || names(s.matched_synonym)) ??
    (partial.length === 1 ? partial[0] : undefined);
  const similar = suggestions.filter((s) => s !== chosen).map((s) => s.name);
  const list = similar.join(", ");

  if (chosen) {
    const notes = [
      !names(chosen.name) && `"${requested}" was read as the breed **${chosen.name}**.`,
      list && `Not included, listed as separate breeds: ${list}.`,
    ].filter(Boolean);
    return {
      match: {
        requested,
        matched: chosen.name,
        similar,
        ...(notes.length > 0 && { note: notes.join(" ") }),
      },
      filter: { primary_breed: chosen.name },
    };
  }

  // Several breeds carry the text in their name ("Shepherd"), so a text search
  // finds them all. It knows no synonyms, hence names only.
  if (partial.length > 1 && partial.every((s) => startsWord(s.name))) {
    return {
      match: {
        requested,
        similar,
        note: `"${requested}" fits several breeds, so this is a text search across them: ${list}.`,
      },
      filter: { search: requested.trim() },
    };
  }

  // The rescue's own wording, as shown on a dog ("Podenco x Galgo Español")
  return {
    match: {
      requested,
      similar,
      note: `"${requested}" is not a listed breed, so only dogs whose rescue uses exactly that wording are included. ${
        list
          ? `Did you mean: ${list}?`
          : "Use rescuedogs_list_breeds for the breeds available now."
      }`,
    },
    filter: { breed: requested.trim() },
  };
}
