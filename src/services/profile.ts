import type { DogProfilerData } from "../types.js";

// At or below this the profiler is guessing. The site uses the same cut-off, and
// so do the API's energy, experience and compatibility filters, but not its
// home type filter.
const GUESS_CONFIDENCE = 0.5;

const ASSESSED_FIELDS = [
  "energy_level",
  "home_type",
  "yard_required",
  "experience_level",
  "sociability",
  "trainability",
  "exercise_needs",
  "grooming_needs",
  "good_with_children",
  "good_with_dogs",
  "good_with_cats",
] as const satisfies ReadonlyArray<keyof DogProfilerData>;

/**
 * The profile without the answers the profiler only guessed. It fills in every
 * field and scores its confidence, so a listing that says nothing about energy
 * still reads "medium" - for a third of the dogs - with nothing to back it.
 */
export function assessedProfile(
  profile: DogProfilerData | null | undefined
): DogProfilerData | null {
  if (!profile) return null;
  const assessed = { ...profile };
  for (const field of ASSESSED_FIELDS) {
    const confidence = profile.confidence_scores?.[field];
    if (typeof confidence === "number" && confidence <= GUESS_CONFIDENCE) {
      delete assessed[field];
    }
  }
  return assessed;
}
