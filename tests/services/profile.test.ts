import { describe, it, expect } from "vitest";
import { assessedProfile } from "../../src/services/profile.js";
import { toPublicDog, toPublicDogSummary } from "../../src/services/projection.js";
import { formatDogMarkdown } from "../../src/services/formatters.js";
import { mockDog } from "../fixtures/dogs.js";

const guessed = {
  ...mockDog,
  dog_profiler_data: {
    ...mockDog.dog_profiler_data!,
    confidence_scores: { energy_level: 0.5, experience_level: 0.3, home_type: 0.9 },
  },
};

describe("assessedProfile", () => {
  it("drops answers scored 0.5 or less and keeps the rest", () => {
    const profile = assessedProfile(guessed.dog_profiler_data)!;
    expect(profile).not.toHaveProperty("energy_level");
    expect(profile).not.toHaveProperty("experience_level");
    expect(profile.home_type).toBe("house_preferred");
    // No score: nothing says it is a guess
    expect(profile.trainability).toBe("easy");
  });

  it("leaves the API's record untouched", () => {
    assessedProfile(guessed.dog_profiler_data);
    expect(guessed.dog_profiler_data.energy_level).toBe("high");
  });

  it("returns null without a profile", () => {
    expect(assessedProfile(null)).toBeNull();
    expect(assessedProfile(undefined)).toBeNull();
  });

  // The profiler defaults to "medium" energy when a listing says nothing
  it("keeps guesses out of every view of the dog", () => {
    expect(toPublicDog(guessed).profile).not.toHaveProperty("energy_level");
    expect(toPublicDog(guessed).profile).not.toHaveProperty("confidence_scores");
    expect(toPublicDogSummary(guessed)).not.toHaveProperty("energy_level");
    expect(toPublicDogSummary(guessed)).not.toHaveProperty("experience_level");
    const text = formatDogMarkdown(guessed);
    expect(text).not.toContain("Energy Level");
    expect(text).not.toContain("Experience Needed");
    expect(text).toContain("Home Type");
  });
});
