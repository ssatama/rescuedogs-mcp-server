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
    // The search itself may still work, if only on the rescue's own wording
    return {
      match: {
        requested,
        similar: [],
        note: `Breed lookup is unavailable right now, so only dogs whose rescue uses exactly the wording "${requested}" are included. There may be more; try again later.`,
      },
      filter: { breed: requested.trim() },
    };
  }

  const names = (term: string | null) => term !== null && normalizeBreed(term) === key;
  const startsWord = (term: string | null) =>
    term !== null && ` ${normalizeBreed(term)}`.includes(` ${key}`);

  // A breed that has the text in its name beats one that has it in a synonym:
  // "Cocker" is Cocker Spaniel, not Cockapoo ("cockerpoo")
  const byName = suggestions.filter((s) => startsWord(s.name));
  const partial =
    byName.length > 0 ? byName : suggestions.filter((s) => startsWord(s.matched_synonym));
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
  // finds them all. It searches dog names too, and knows no synonyms.
  if (byName.length > 1) {
    return {
      match: {
        requested,
        similar,
        note: `"${requested}" fits several breeds (${byName.map((s) => s.name).join(", ")}), so this is a text search. It also finds dogs named "${requested}"; set breed to one of these for that breed only.`,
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
