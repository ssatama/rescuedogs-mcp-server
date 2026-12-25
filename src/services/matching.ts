import { apiClient } from "./api-client.js";
import { homeNotes, householdNotes, householdUnknown } from "./match-notes.js";
import { assessedProfile } from "./profile.js";
import {
  ENERGY_PREFERENCE,
  EXPERIENCE_ACCEPTED,
  energyFilter,
} from "../utils/mappings.js";
import { RETRY_DELAY_MS } from "../constants.js";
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
// For when the order depends on an answer the API can't filter on: covers the
// largest such list, 211 medium-energy dogs good with children (December 2026)
const WIDE_PAGE = 250;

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

  const searches = homes.flatMap((home_type) =>
    EXPERIENCE_ACCEPTED[experience]!.flatMap((experience_level) => {
      // Under 50 dogs each, so one search takes them all, whatever their energy
      const fewDogs = home_type === "apartment_ok" || experience_level === "first_time_ok";
      // The energy filter leaves out dogs whose level isn't known, over a third
      // of them. The search without one picks those up.
      const energies = fewDogs ? [undefined] : [...suitable, undefined];
      return energies.map((energy) => ({
        ...required,
        ...energyFilter(energy),
        home_type,
        experience_level,
        // Most dogs good with children suit older ones only, and the API can't
        // put the plain yes first
        limit: fewDogs || (required.good_with_kids && energy) ? WIDE_PAGE : PAGE,
      }));
    })
  );
  // Together, and with one short try each: one that is slow or fails must not
  // hold up what the others found. They try again only when all have failed.
  const searchAll = () =>
    Promise.allSettled(searches.map((params) => apiClient.searchDogs(params, true)));
  let pages = await searchAll();
  if (pages.every((page) => page.status === "rejected")) {
    await new Promise((resolve) => setTimeout(resolve, RETRY_DELAY_MS));
    pages = await searchAll();
  }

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
  // House_preferred includes dogs that can't do without a yard
  if (apartment && profile?.yard_required) return undefined;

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
