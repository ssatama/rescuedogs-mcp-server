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
  // The energy filter leaves out dogs whose level isn't known, over a third of
  // them. The search without one picks those up.
  const suitable = ENERGY_PREFERENCE[activity_level]!;
  const levels = EXPERIENCE_ACCEPTED[experience]!;
  // Only an apartment narrows the choice. house_required is left out there.
  const homes = living_situation === "apartment" ? ["apartment_ok", "house_preferred"] : [undefined];

  const matches: MatchedDog[] = [];
  const seen = new Set<number>();
  let failure: PromiseRejectedResult | undefined;
  const household = required.good_with_kids || required.good_with_dogs || required.good_with_cats;

  for (const home_type of homes) {
    const candidates: Candidate[] = [];
    // The API can't tell a plain yes from a qualified one, or a known apartment
    // dog from a guessed one, so rank all of those rather than its first few
    const rankAll = household || home_type === "apartment_ok";
    const energies = rankAll ? [undefined] : [...suitable, undefined];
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
              limit: rankAll ? ALL : PAGE,
            })
          )
        )
      )
    );
    for (const pages of results) {
      failure ??= pages.find((page) => page.status === "rejected");
      const found = pages.map((page) => (page.status === "fulfilled" ? page.value : []));
      for (const dog of interleave(found)) {
        const candidate = assess(dog, suitable, home_type, required);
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
    // No second round for an API that is down, or once there is something to show
    const down = results.flat().every((page) => page.status === "rejected");
    if (down || matches.length >= (failure ? 1 : limit)) break;
  }

  if (failure && matches.length === 0) throw failure.reason;
  return { matches: matches.slice(0, limit), incomplete: failure !== undefined };
}

/** How well a dog fits, or undefined if it is known not to or may be unsafe. */
function assess(
  dog: Dog,
  suitable: readonly string[],
  home_type: string | undefined,
  required: SearchParams
): Candidate | undefined {
  const readable = (level: string) => level.replace("_", " ");
  const energy = assessedProfile(dog.dog_profiler_data)?.energy_level;
  // As in the API's "high" band, a very_high dog suits where a high one does
  const level = energy === "very_high" && !suitable.includes(energy) ? "high" : energy;
  const energyRank = level ? suitable.indexOf(level) : 0;
  if (energyRank === -1) return undefined;

  // The API's filters let a few unknowns through
  if (householdUnknown(dog, required)) return undefined;
  const household = householdNotes(dog, required);
  // Whichever home type was searched, the adopter's question is an apartment
  const homeUnknown = homeNotes(dog, { home_type: home_type && "apartment_ok" });
  const home =
    homeUnknown.length === 0 && home_type === "house_preferred"
      ? ["a house is preferred over an apartment"]
      : homeUnknown;
  const energyNotes = !energy
    ? ["energy level not known"]
    : energyRank > 0
      ? [`${readable(energy)} energy rather than ${readable(suitable[0]!)}`]
      : [];

  return {
    dog,
    notes: [...household, ...energyNotes, ...home],
    rank: [
      home_type === "apartment_ok" ? homeUnknown.length : 0,
      energy ? 0 : 1,
      household.length,
      energyRank,
    ],
  };
}
