import { apiClient } from "./api-client.js";
import { assessedProfile } from "./profile.js";
import {
  ENERGY_PREFERENCE,
  EXPERIENCE_ACCEPTED,
  energyFilter,
} from "../utils/mappings.js";
import type { Dog } from "../types.js";

type SearchParams = Parameters<typeof apiClient.searchDogs>[0];

interface Lifestyle {
  living_situation: string;
  activity_level: string;
  experience: string;
}

interface MatchedDog {
  dog: Dog;
  /** What falls short of the stated lifestyle; empty for a full match. */
  notes: string[];
}

interface Matches {
  matches: MatchedDog[];
  /** A search failed after others had found dogs, so there may be more. */
  incomplete: boolean;
}

// All dogs that may suit an apartment (46 in December 2026), so that the
// confirmed ones can go before the guesses
const APARTMENT_PAGE = 100;

const HOME_NOTES = {
  unknown: "not known whether an apartment suits",
  house_preferred: "a house is preferred over an apartment",
};

function notesFor(dog: Dog, energy: string, home_type: string | undefined, ideal: string): string[] {
  const profile = assessedProfile(dog.dog_profiler_data);
  const notes: string[] = [];
  if (energy !== ideal) {
    const actual = profile?.energy_level ?? energy;
    notes.push(`${actual.replace("_", " ")} energy rather than ${ideal.replace("_", " ")}`);
  }
  // The API filters on home type even where it is only a guess
  if (home_type && !profile?.home_type) notes.push(HOME_NOTES.unknown);
  else if (home_type === "house_preferred") notes.push(HOME_NOTES.house_preferred);
  return notes;
}

/** Takes from each list in turn, so no one list crowds out the rest. */
function interleave<T>(lists: T[][]): T[] {
  const longest = Math.max(0, ...lists.map((list) => list.length));
  return Array.from({ length: longest }, (_, i) => lists.flatMap((list) => list.slice(i, i + 1))).flat();
}

/**
 * Dogs for a lifestyle, best matches first. Energy and home type are
 * preferences: when too few dogs fit, the next closest follow, with a note on
 * what differs. `required` (country and household) and experience never relax,
 * as a wrong match there is unsafe or impossible.
 */
export async function findMatches(
  { living_situation, activity_level, experience }: Lifestyle,
  required: SearchParams,
  limit: number
): Promise<Matches> {
  const energies = ENERGY_PREFERENCE[activity_level]!;
  // Only an apartment narrows the choice. house_required is left out there.
  const homes = living_situation === "apartment" ? ["apartment_ok", "house_preferred"] : [undefined];
  const matches: MatchedDog[] = [];
  const seen = new Set<number>();

  for (const home_type of homes) {
    // Dogs whose apartment_ok is only a guess, after those where it is known
    const guesses: MatchedDog[] = [];
    for (const energy of energies) {
      let pages: Dog[][];
      try {
        pages = await Promise.all(
          EXPERIENCE_ACCEPTED[experience]!.map((experience_level) =>
            apiClient.searchDogs({
              ...required,
              ...energyFilter(energy),
              home_type,
              experience_level,
              limit: home_type === "apartment_ok" ? APARTMENT_PAGE : limit,
            })
          )
        );
      } catch (error) {
        const found = [...matches, ...guesses];
        if (found.length === 0) throw error;
        return { matches: found.slice(0, limit), incomplete: true };
      }
      for (const dog of interleave(pages)) {
        if (seen.has(dog.id)) continue;
        seen.add(dog.id);
        const match = { dog, notes: notesFor(dog, energy, home_type, energies[0]!) };
        const guessed = home_type === "apartment_ok" && match.notes.includes(HOME_NOTES.unknown);
        (guessed ? guesses : matches).push(match);
      }
      if (matches.length >= limit) break;
    }
    matches.push(...guesses);
    if (matches.length >= limit) break;
  }
  return { matches: matches.slice(0, limit), incomplete: false };
}
