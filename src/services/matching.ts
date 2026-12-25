import { apiClient } from "./api-client.js";
import { compatibilityLabel } from "./formatters.js";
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

interface Candidate extends MatchedDog {
  /** Compared left to right; lower is better. */
  rank: number[];
}

interface Matches {
  matches: MatchedDog[];
  /** A search failed, so there may be more or better matches. */
  incomplete: boolean;
}

// More than are shown, so that the best of them can go first. It covers every
// dog the API lists for an apartment (46 in December 2026).
const PAGE = 50;

const HOUSEHOLD = [
  ["good_with_kids", "good_with_children", "children"],
  ["good_with_dogs", "good_with_dogs", "other dogs"],
  ["good_with_cats", "good_with_cats", "cats"],
] as const;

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
  // The energy filter leaves out dogs whose level isn't known, over a third of
  // them. The search without one picks those up.
  const energies = [...ENERGY_PREFERENCE[activity_level]!, undefined];
  const levels = EXPERIENCE_ACCEPTED[experience]!;
  // Only an apartment narrows the choice. house_required is left out there.
  const homes = living_situation === "apartment" ? ["apartment_ok", "house_preferred"] : [undefined];

  const matches: MatchedDog[] = [];
  const seen = new Set<number>();
  let failure: PromiseRejectedResult | undefined;

  for (const home_type of homes) {
    const candidates: Candidate[] = [];
    // Together, as one after another could outlast the client's patience
    const results = await Promise.all(
      energies.map((energy) =>
        Promise.allSettled(
          levels.map((experience_level) =>
            apiClient.searchDogs({
              ...required,
              ...energyFilter(energy),
              home_type,
              experience_level,
              limit: PAGE,
            })
          )
        )
      )
    );
    for (const [i, pages] of results.entries()) {
      failure ??= pages.find((page) => page.status === "rejected");
      const found = pages.map((page) => (page.status === "fulfilled" ? page.value : []));
      for (const dog of interleave(found)) {
        const candidate = assess(dog, energies, i, home_type, required);
        if (!candidate || seen.has(dog.id)) continue;
        seen.add(dog.id);
        candidates.push(candidate);
      }
    }
    candidates.sort((a, b) => {
      const differs = a.rank.findIndex((value, i) => value !== b.rank[i]);
      return differs === -1 ? 0 : a.rank[differs]! - b.rank[differs]!;
    });
    matches.push(...candidates.map(({ dog, notes }) => ({ dog, notes })));
    if (matches.length >= limit) break;
  }

  if (failure && matches.length === 0) throw failure.reason;
  return { matches: matches.slice(0, limit), incomplete: failure !== undefined };
}

/** How well a dog fits, or undefined if its energy is known not to. */
function assess(
  dog: Dog,
  energies: ReadonlyArray<string | undefined>,
  energyIndex: number,
  home_type: string | undefined,
  required: SearchParams
): Candidate | undefined {
  const profile = assessedProfile(dog.dog_profiler_data);
  const readable = (level: string) => level.replace("_", " ");
  const ideal = readable(energies[0]!);
  const energy = profile?.energy_level;

  const energyNotes: string[] = [];
  if (energies[energyIndex] === undefined) {
    // Known levels have a search of their own, or don't suit
    if (energy) return undefined;
    energyNotes.push("energy level not known");
  } else if (energyIndex > 0) {
    energyNotes.push(`${readable(energy ?? energies[energyIndex]!)} energy rather than ${ideal}`);
  }

  // The API's filters also pass a qualified yes, such as "older_children"
  const householdNotes = HOUSEHOLD.flatMap(([filter, field, who]) => {
    const answer = profile?.[field];
    if (!required[filter] || answer === "yes") return [];
    return [`${who}: ${compatibilityLabel(answer)?.toLowerCase() ?? "not known"}`];
  });

  // The API filters on home type even where it is only a guess
  const homeUnknown = home_type !== undefined && !profile?.home_type;
  const homeNotes = homeUnknown
    ? ["not known whether an apartment suits"]
    : home_type === "house_preferred"
      ? ["a house is preferred over an apartment"]
      : [];

  return {
    dog,
    notes: [...householdNotes, ...energyNotes, ...homeNotes],
    rank: [
      home_type === "apartment_ok" && homeUnknown ? 1 : 0,
      householdNotes.length,
      energyIndex,
    ],
  };
}
