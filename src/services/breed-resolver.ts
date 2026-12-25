import { MAX_BREED_SUGGESTIONS } from "../constants.js";
import { apiClient } from "./api-client.js";
import { cacheService } from "./cache-service.js";
import type { BreedSuggestion } from "../types.js";

/** How a requested breed was read, returned so the caller can see it. */
interface BreedMatch {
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

/**
 * The part of a breed's name that reads as `key`, in the name's own spelling.
 * The text search ignores case only, so "shepherd-dog" or "Espanol" as typed
 * finds nothing.
 */
function spellingIn(name: string, key: string): string {
  for (let start = 0; start < name.length; start++) {
    for (let end = start + 1; end <= name.length; end++) {
      if (normalizeBreed(name.slice(start, end)) === key) return name.slice(start, end).replace(/^[^\p{L}\p{N}]+/u, "");
    }
  }
  return key;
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
): Promise<{ match: BreedMatch; filter: BreedFilter; lookupFailed?: true }> {
  const key = normalizeBreed(requested);
  let suggestions: BreedSuggestion[];
  try {
    suggestions = key ? await suggestBreeds(key) : [];
  } catch {
    // The search itself may still work
    return {
      match: {
        requested,
        similar: [],
        note: `Breed lookup is unavailable right now, so this is a text search for "${requested}" in dogs' breeds and names. There may be more; try again later.`,
      },
      filter: { search: requested.trim() },
      lookupFailed: true,
    };
  }

  const names = (term: string | null) => term !== null && normalizeBreed(term) === key;
  // Breeds with the typed text at the start of a word in their name
  const byName = suggestions.filter((s) => ` ${normalizeBreed(s.name)}`.includes(` ${key}`));
  const [only] = byName.length === 1 ? byName : [];
  // The start of one breed's name is that breed ("Labrador"). Its end may not
  // be: with no Bull Terriers listed, "Bull Terrier" is only part of
  // Staffordshire Bull Terrier.
  const chosen =
    suggestions.find((s) => names(s.name) || names(s.matched_synonym)) ??
    (only && normalizeBreed(only.name).startsWith(key) ? only : undefined);
  const similar = suggestions.filter((s) => s !== chosen).map((s) => s.name);
  const list = similar.join(", ");
  const more =
    suggestions.length >= MAX_BREED_SUGGESTIONS &&
    "There may be more: rescuedogs_list_breeds has every breed.";

  if (chosen) {
    const notes = [
      !names(chosen.name) && `"${requested}" was read as the breed **${chosen.name}**.`,
      list && `Not included, listed as separate breeds: ${list}.`,
      more,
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

  // The text is part of other breeds' names ("Shepherd", "Husky"): a text
  // search finds them all, dogs with that name included, and claims no match.
  if (byName.length > 0) {
    return {
      match: {
        requested,
        similar,
        note: [
          `"${requested}" is not a listed breed by itself but is part of: ${byName.map((s) => s.name).join(", ")}.`,
          more,
          `This is a text search, which also finds dogs named "${requested}"; set breed to a listed name for that breed only.`,
        ]
          .filter(Boolean)
          .join(" "),
      },
      filter: { search: spellingIn(byName[0]!.name, key) },
    };
  }

  // Perhaps a cross, whose listed breed is another ("Podenco x Galgo Español").
  // The API's `breed` filter would find those too, but only in the same case.
  return {
    match: {
      requested,
      similar,
      note: `"${requested}" is not a listed breed, so this is a text search for it in dogs' breeds and names. ${
        list
          ? `Did you mean: ${list}?`
          : "Use rescuedogs_list_breeds for the breeds available now."
      }`,
    },
    filter: { search: requested.trim() },
  };
}
