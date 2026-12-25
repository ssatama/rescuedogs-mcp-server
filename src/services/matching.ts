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

export interface MatchedDog {
  dog: Dog;
  /** What falls short of the stated lifestyle; empty for a full match. */
  notes: string[];
}

interface Tier {
  energy: string;
  home_type?: string;
}

/** Combinations to search, best first. */
function tiersFor({ living_situation, activity_level }: Lifestyle): Tier[] {
  const energies = ENERGY_PREFERENCE[activity_level]!;
  // Only an apartment narrows the choice. house_required is left out there.
  const homes = living_situation === "apartment" ? ["apartment_ok", "house_preferred"] : [undefined];
  return homes.flatMap((home_type) => energies.map((energy) => ({ energy, home_type })));
}

function notesFor(dog: Dog, tier: Tier, lifestyle: Lifestyle): string[] {
  const notes: string[] = [];
  const ideal = ENERGY_PREFERENCE[lifestyle.activity_level]![0]!;
  if (tier.energy !== ideal) {
    const energy = assessedProfile(dog.dog_profiler_data)?.energy_level ?? tier.energy;
    notes.push(`${energy.replace("_", " ")} energy rather than ${ideal.replace("_", " ")}`);
  }
  if (tier.home_type === "house_preferred") {
    notes.push(
      assessedProfile(dog.dog_profiler_data)?.home_type
        ? "a house is preferred over an apartment"
        : "not known whether an apartment suits"
    );
  }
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
  lifestyle: Lifestyle,
  required: SearchParams,
  limit: number
): Promise<MatchedDog[]> {
  const matches = new Map<number, MatchedDog>();
  for (const tier of tiersFor(lifestyle)) {
    const pages = await Promise.all(
      EXPERIENCE_ACCEPTED[lifestyle.experience]!.map((experience_level) =>
        apiClient.searchDogs({
          ...required,
          ...energyFilter(tier.energy),
          home_type: tier.home_type,
          experience_level,
          limit,
        })
      )
    );
    for (const dog of interleave(pages)) {
      if (!matches.has(dog.id)) {
        matches.set(dog.id, { dog, notes: notesFor(dog, tier, lifestyle) });
      }
      if (matches.size === limit) return [...matches.values()];
    }
  }
  return [...matches.values()];
}
