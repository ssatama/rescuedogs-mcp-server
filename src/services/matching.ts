import { apiClient } from "./api-client.js";
import { homeNotes, householdNotes, householdUnknown } from "./match-notes.js";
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

// Enough when the API's filters alone decide the order
const PAGE = 50;
// The API's maximum, for when the order depends on answers it can't filter on.
// The largest such list is the 872 dogs good with dogs (December 2026).
const ALL = 1000;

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
  const suitable = ENERGY_PREFERENCE[activity_level]!;
  const apartment = living_situation === "apartment";
  // Only an apartment narrows the choice. house_required is left out there.
  const homes = apartment ? ["apartment_ok", "house_preferred"] : [undefined];
  const household = required.good_with_kids || required.good_with_dogs || required.good_with_cats;

  const searches = homes.flatMap((home_type) => {
    // The API can't tell a plain yes from a qualified one, or a known apartment
    // dog from a guessed one, so rank all of those rather than its first few
    const rankAll = household || home_type === "apartment_ok";
    // The energy filter leaves out dogs whose level isn't known, over a third
    // of them. The search without one picks those up.
    const energies = rankAll ? [undefined] : [...suitable, undefined];
    return energies.flatMap((energy) =>
      EXPERIENCE_ACCEPTED[experience]!.map((experience_level) => ({
        ...required,
        ...energyFilter(energy),
        home_type,
        experience_level,
        limit: rankAll ? ALL : PAGE,
      }))
    );
  });
  // Together, as one after another could outlast the client's patience
  const pages = await Promise.allSettled(searches.map((params) => apiClient.searchDogs(params)));

  const candidates = new Map<number, Candidate>();
  for (const dog of interleave(pages.map((page) => (page.status === "fulfilled" ? page.value : [])))) {
    const candidate = assess(dog, suitable, apartment, required);
    if (candidate && !candidates.has(dog.id)) candidates.set(dog.id, candidate);
  }
  const matches = [...candidates.values()]
    .sort((a, b) => {
      const differs = a.rank.findIndex((value, i) => value !== b.rank[i]);
      return differs === -1 ? 0 : a.rank[differs]! - b.rank[differs]!;
    })
    .slice(0, limit)
    .map(({ dog, notes }) => ({ dog, notes }));

  const failure = pages.find((page) => page.status === "rejected");
  if (failure && matches.length === 0) throw failure.reason;
  return { matches, incomplete: failure !== undefined };
}

/** How well a dog fits, or undefined if it is known not to or may be unsafe. */
function assess(
  dog: Dog,
  suitable: readonly string[],
  apartment: boolean,
  required: SearchParams
): Candidate | undefined {
  // The API's filters let a few unknowns through
  if (householdUnknown(dog, required)) return undefined;

  const readable = (level: string) => level.replace("_", " ");
  const profile = assessedProfile(dog.dog_profiler_data);
  const energy = profile?.energy_level;
  // As in the API's "high" band, a very_high dog suits where a high one does
  const level = energy === "very_high" && !suitable.includes(energy) ? "high" : energy;
  const energyRank = level ? suitable.indexOf(level) : 0;
  if (energyRank === -1) return undefined;

  const household = householdNotes(dog, required);
  const energyNotes = !energy
    ? ["energy level not known"]
    : energyRank > 0
      ? [`${readable(energy)} energy rather than ${readable(suitable[0]!)}`]
      : [];
  const home = !apartment
    ? []
    : profile?.home_type === "house_preferred"
      ? ["a house is preferred over an apartment"]
      : homeNotes(dog, { home_type: "apartment_ok" });

  return {
    dog,
    notes: [...household, ...energyNotes, ...home],
    rank: [home.length, energy ? 0 : 1, household.length, energyRank],
  };
}
