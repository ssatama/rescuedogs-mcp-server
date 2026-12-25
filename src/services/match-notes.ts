import { compatibilityLabel } from "./formatters.js";
import { assessedProfile } from "./profile.js";
import type { Dog } from "../types.js";

interface Filters {
  home_type?: string;
  good_with_kids?: boolean;
  good_with_dogs?: boolean;
  good_with_cats?: boolean;
}

const HOUSEHOLD = [
  ["good_with_kids", "good_with_children", "children"],
  ["good_with_dogs", "good_with_dogs", "other dogs"],
  ["good_with_cats", "good_with_cats", "cats"],
] as const;

/** The answers to the household filters that aren't a plain yes. */
function qualified(dog: Dog, filters: Filters): Array<{ who: string; label: string | null }> {
  const profile = assessedProfile(dog.dog_profiler_data);
  return HOUSEHOLD.filter(([filter, field]) => filters[filter] && profile?.[field] !== "yes").map(
    ([, field, who]) => ({ who, label: compatibilityLabel(profile?.[field]) })
  );
}

/** The API's compatibility filters also pass a qualified yes, such as "older_children". */
export function householdNotes(dog: Dog, filters: Filters): string[] {
  return qualified(dog, filters).map(
    ({ who, label }) => `${who}: ${label?.toLowerCase() ?? "not known"}`
  );
}

export function householdUnknown(dog: Dog, filters: Filters): boolean {
  return qualified(dog, filters).some(({ label }) => label === null);
}

/** The API's home type filter also passes dogs whose home type is only a guess. */
export function homeNotes(dog: Dog, { home_type }: Filters): string[] {
  if (!home_type || assessedProfile(dog.dog_profiler_data)?.home_type) return [];
  return [
    home_type === "apartment_ok" ? "not known whether an apartment suits" : "home type not known",
  ];
}
