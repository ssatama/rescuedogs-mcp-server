import { CHARACTER_LIMIT, DISPLAY_LIMITS } from "../constants.js";
import type {
  Compatibility,
  Dog,
  DogProfilerData,
  Organization,
  BreedCount,
  BreedStats,
  QualifyingBreed,
  Statistics,
  FilterCountsResponse,
  LifestyleCounts,
} from "../types.js";
import { sizeLabel } from "../utils/mappings.js";
import { dogPageUrl, isAvailable, listedOn, locationCountry } from "./projection.js";
import { assessedProfile } from "./profile.js";

// Formats the AI profiler block that the API returns inline on every animal.
function formatProfileSections(data: DogProfilerData, parts: string[]): void {
  if (data.description) {
    parts.push("## About");
    parts.push("");
    parts.push(data.description);
    parts.push("");
  }

  if (data.personality_traits && data.personality_traits.length > 0) {
    parts.push("## Personality");
    parts.push("");
    parts.push(data.personality_traits.map((t) => `- ${t}`).join("\n"));
    parts.push("");
  }

  if (data.favorite_activities && data.favorite_activities.length > 0) {
    parts.push("## Favourite Activities");
    parts.push("");
    parts.push(data.favorite_activities.map((i) => `- ${i}`).join("\n"));
    parts.push("");
  }

  const requirements: string[] = [];
  if (data.energy_level) {
    requirements.push(`- **Energy Level:** ${formatEnumValue(data.energy_level)}`);
  }
  if (data.exercise_needs) {
    requirements.push(`- **Exercise Needs:** ${formatEnumValue(data.exercise_needs)}`);
  }
  if (data.home_type) {
    requirements.push(`- **Home Type:** ${formatEnumValue(data.home_type)}`);
  }
  if (data.experience_level) {
    requirements.push(
      `- **Experience Needed:** ${formatEnumValue(data.experience_level)}`
    );
  }
  if (data.trainability) {
    requirements.push(`- **Trainability:** ${formatEnumValue(data.trainability)}`);
  }
  if (data.grooming_needs) {
    requirements.push(`- **Grooming:** ${formatEnumValue(data.grooming_needs)}`);
  }
  if (requirements.length > 0) {
    parts.push("## Requirements");
    parts.push("");
    parts.push(...requirements);
    parts.push("");
  }

  const compatibility = formatCompatibility(data);
  if (compatibility.length > 0) {
    parts.push("## Gets On With");
    parts.push("");
    parts.push(...compatibility);
    parts.push("");
  }

  // special_needs and medical_needs are semicolon-separated prose, not arrays
  const notes = [data.special_needs, data.medical_needs].filter(
    (n): n is string => Boolean(n)
  );
  if (notes.length > 0) {
    parts.push("## Important Notes");
    parts.push("");
    parts.push(
      notes
        .flatMap((n) => n.split(";"))
        .map((n) => n.trim())
        .filter(Boolean)
        .map((n) => `- ${n}`)
        .join("\n")
    );
    parts.push("");
  }

  if (data.unique_quirk) {
    parts.push("## Fun Fact");
    parts.push("");
    parts.push(data.unique_quirk);
    parts.push("");
  }
}

// Only "unknown" is omitted, so the model never reads absence of data as a no.
// Every other value is rendered: dropping "older_children" would hide a
// child-safety caveat behind what looks like missing data. Values without a
// label here (the API's LLM profiler adds new ones now and then) are shown
// humanized rather than dropped. The contract test checks these keys.
export const COMPATIBILITY_LABELS: Readonly<Record<Compatibility, string | null>> = {
  yes: "Yes",
  no: "No",
  older_children: "Older children only",
  selective: "Selective",
  with_training: "With training",
  unknown: null,
};

export function compatibilityLabel(value: string | null | undefined): string | null {
  if (!value) return null;
  if (Object.hasOwn(COMPATIBILITY_LABELS, value)) {
    return COMPATIBILITY_LABELS[value as Compatibility];
  }
  const text = value.replace(/_/g, " ");
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function formatCompatibility(data: DogProfilerData): string[] {
  return (
    [
      ["Children", compatibilityLabel(data.good_with_children)],
      ["Dogs", compatibilityLabel(data.good_with_dogs)],
      ["Cats", compatibilityLabel(data.good_with_cats)],
    ] as const
  )
    .filter(([, v]) => v !== null)
    .map(([name, v]) => `- **${name}:** ${v}`);
}

export function truncateIfNeeded(text: string): string {
  if (text.length <= CHARACTER_LIMIT) {
    return text;
  }
  const truncated = text.slice(0, CHARACTER_LIMIT - 100);
  return `${truncated}\n\n... (truncated due to length limit)`;
}

export function formatDogMarkdown(dog: Dog): string {
  const parts: string[] = [];
  const profile = assessedProfile(dog.dog_profiler_data);

  // Header with name
  parts.push(`# ${dog.name}`);
  parts.push("");

  const available = isAvailable(dog);
  if (!available) {
    const status =
      dog.status && !["available", "unknown"].includes(dog.status)
        ? ` (status: ${dog.status})`
        : "";
    parts.push(
      `**Not currently available${status}.** The rescue no longer lists ${dog.name} as available, so ${dog.name} may already have a home. Use \`rescuedogs_search_dogs\` to find dogs available now.`
    );
    parts.push("");
  }

  // Tagline if available
  if (profile?.tagline) {
    parts.push(`*${profile.tagline}*`);
    parts.push("");
  }

  // Basic info
  parts.push("## Basic Information");
  parts.push("");
  if (dog.breed || dog.standardized_breed) {
    parts.push(`- **Breed:** ${dog.standardized_breed || dog.breed}`);
  }
  if (dog.age_text) {
    parts.push(`- **Age:** ${dog.age_text}`);
  }
  if (dog.sex) {
    parts.push(`- **Sex:** ${dog.sex}`);
  }
  if (dog.standardized_size || dog.size) {
    parts.push(`- **Size:** ${sizeLabel(dog.standardized_size || dog.size!)}`);
  }
  if (dog.breed_group) {
    parts.push(`- **Breed Group:** ${dog.breed_group}`);
  }
  if (locationCountry(dog)) {
    parts.push(`- **Currently in:** ${locationCountry(dog)}`);
  }
  if (listedOn(dog)) {
    parts.push(`- **Listed since:** ${listedOn(dog)}`);
  }
  parts.push("");

  if (profile) {
    formatProfileSections(profile, parts);
  }

  // Listed even when the image content shows one: include_image may be off,
  // or the fetch may have failed
  if (dog.images && dog.images.length > 0) {
    parts.push(`## Photos (${dog.images.length})`);
    parts.push("");
    parts.push(dog.images.map((image) => `- ${image.url}`).join("\n"));
    parts.push("");
  }

  // Organization info
  if (dog.organization) {
    parts.push("## Rescue Organization");
    parts.push("");
    parts.push(`- **Name:** ${dog.organization.name}`);
    if (dog.organization.city && dog.organization.country) {
      parts.push(`- **Based in:** ${dog.organization.city}, ${dog.organization.country}`);
    }
    if (dog.organization.website_url) {
      parts.push(`- **Website:** ${dog.organization.website_url}`);
    }
    parts.push("");
  }

  // Adoption link (CRITICAL: traffic driver)
  parts.push("## Adoption");
  parts.push("");
  parts.push(
    available
      ? `**Apply to adopt ${dog.name}:** ${dog.adoption_url}`
      : `**Original listing (may be gone):** ${dog.adoption_url}`
  );
  parts.push("");
  parts.push(`*View full profile on rescuedogs.me: ${dogPageUrl(dog)}*`);

  return truncateIfNeeded(parts.join("\n"));
}

export function formatDogsListMarkdown(
  dogs: Dog[],
  pagination?: { offset: number; hasMore: boolean; total?: number },
  /** Per dog, by position: what falls short of a lifestyle match */
  notes: string[][] = []
): string {
  if (dogs.length === 0) {
    return `# No Dogs Found

No dogs found matching your criteria.

**Suggestions:**
- Use \`rescuedogs_get_filter_counts\` to see available filter options
- Try removing some filters to broaden your search
- Check \`rescuedogs_list_organizations\` to find organizations with available dogs

*Note: We aggregate dogs from European and UK rescues only.*`;
  }

  const parts: string[] = [];
  const total = pagination?.total;
  parts.push(
    `# Search Results (${total !== undefined && total > dogs.length ? `${dogs.length} of ${total}` : dogs.length} dogs)`
  );
  parts.push("");

  for (const [index, dog] of dogs.entries()) {
    parts.push(`## ${dog.name}`);
    if (dog.dog_profiler_data?.tagline) {
      parts.push(`*${dog.dog_profiler_data.tagline}*`);
    }
    parts.push("");

    const details: string[] = [];
    if (dog.standardized_breed || dog.breed) {
      details.push(`**Breed:** ${dog.standardized_breed || dog.breed}`);
    }
    if (dog.age_text) details.push(`**Age:** ${dog.age_text}`);
    if (dog.sex) details.push(`**Sex:** ${dog.sex}`);
    if (dog.standardized_size) details.push(`**Size:** ${sizeLabel(dog.standardized_size)}`);
    if (locationCountry(dog)) details.push(`**Currently in:** ${locationCountry(dog)}`);
    if (listedOn(dog)) details.push(`**Listed:** ${listedOn(dog)}`);

    parts.push(details.join(" | "));
    parts.push("");

    const dogNotes = notes[index];
    if (dogNotes?.length) {
      parts.push(`**Not a full match:** ${dogNotes.join("; ")}`);
    }

    if (dog.organization) {
      parts.push(`**Rescue:** ${dog.organization.name} (based in ${dog.organization.country})`);
    }

    parts.push(`**Slug:** \`${dog.slug}\``);
    parts.push(`**Adopt:** ${dog.adoption_url}`);
    parts.push("");
    parts.push("---");
    parts.push("");
  }

  // Add pagination indicator if provided
  if (pagination) {
    const start = pagination.offset + 1;
    const end = pagination.offset + dogs.length;
    parts.push(
      `*Showing ${start}-${end}${total !== undefined ? ` of ${total}` : ""}.${pagination.hasMore ? " More results available - increase offset to see more." : ""}*`
    );
    parts.push("");
  }

  parts.push("*Pass a slug to rescuedogs_get_dog_details to see the full profile for that dog.*");

  return truncateIfNeeded(parts.join("\n"));
}

/**
 * @param filterLabel Describes the breed_group / min_count filters applied to
 * qualifying_breeds, if any. The stats totals stay platform-wide after
 * filtering, so a filtered list needs its own count and labelled totals.
 */
export function formatBreedStatsMarkdown(
  stats: BreedStats,
  limit?: number,
  filterLabel?: string
): string {
  const parts: string[] = [];
  const breeds = limit
    ? stats.qualifying_breeds.slice(0, limit)
    : stats.qualifying_breeds;

  // All shown, whatever the limit: they are only names and counts
  const rare = stats.other_breeds ?? [];

  parts.push("# Available Breeds");
  parts.push("");
  if (filterLabel) {
    const matched = [...stats.qualifying_breeds, ...rare];
    const listed = [...breeds, ...rare];
    const countDogs = (list: BreedCount[]) =>
      list.reduce((sum, b) => sum + b.count, 0).toLocaleString();
    const noun = matched.length === 1 ? "breed" : "breeds";
    let summary: string;
    if (matched.length === 0) {
      summary = `No breeds match ${filterLabel}.`;
    } else if (listed.length < matched.length) {
      summary = `Showing ${listed.length} of ${matched.length} ${noun} matching ${filterLabel} (${countDogs(listed)} of ${countDogs(matched)} dogs). Increase limit to see more.`;
    } else {
      summary = `Showing ${matched.length} ${noun} (${countDogs(matched)} dogs) matching ${filterLabel}.`;
    }
    parts.push(`**${summary}**`);
    parts.push("");
    parts.push("Platform-wide totals, across all breeds:");
    parts.push("");
  }
  parts.push(`**Total Dogs:** ${stats.total_dogs.toLocaleString()}`);
  parts.push(`**Unique Breeds:** ${stats.unique_breeds.toLocaleString()}`);
  parts.push(`**Purebred:** ${stats.purebred_count.toLocaleString()}`);
  parts.push(`**Crossbreed/Mixed:** ${stats.crossbreed_count.toLocaleString()}`);
  parts.push("");

  if (stats.breed_groups.length > 0) {
    parts.push("## Breed Groups");
    parts.push("");
    for (const group of stats.breed_groups) {
      parts.push(`- **${group.name}:** ${group.count} dogs`);
    }
    parts.push("");
  }

  if (rare.length > 0) {
    parts.push("## Rare Breeds (1 or 2 dogs each)");
    parts.push("");
    parts.push(rare.map((b) => `${b.primary_breed} (${b.count})`).join(", "));
    parts.push("");
  }

  if (breeds.length > 0) {
    parts.push("## Top Breeds");
    parts.push("");
    for (const breed of breeds) {
      parts.push(`### ${breed.primary_breed} (${breed.count} dogs)`);
      parts.push("");
      formatBreedDetails(breed, parts);
      parts.push("");
    }
  }

  return truncateIfNeeded(parts.join("\n"));
}

function formatBreedDetails(breed: QualifyingBreed, parts: string[]): void {
  if (breed.breed_group) {
    parts.push(`- **Group:** ${breed.breed_group}`);
  }
  if (breed.breed_type) {
    parts.push(`- **Type:** ${breed.breed_type}`);
  }
  if (breed.personality_traits.length > 0) {
    parts.push(`- **Traits:** ${breed.personality_traits.slice(0, DISPLAY_LIMITS.MAX_BREED_TRAITS).join(", ")}`);
  }
  if (breed.organization_count > 0) {
    parts.push(`- **Available from:** ${breed.organization_count} organizations`);
  }
}

export function formatOrganizationMarkdown(org: Organization): string {
  const parts: string[] = [];

  parts.push(`## ${org.name}`);
  parts.push("");
  if (org.description) {
    parts.push(org.description);
    parts.push("");
  }

  parts.push("### Details");
  parts.push("");
  parts.push(`- **ID:** ${org.id} (organization_id for rescuedogs_search_dogs)`);
  parts.push(`- **Location:** ${org.city}, ${org.country}`);
  if (org.adoption_fees?.usual_fee != null) {
    const currency = org.adoption_fees.currency ? ` ${org.adoption_fees.currency}` : "";
    parts.push(`- **Usual Adoption Fee:** ${org.adoption_fees.usual_fee}${currency}`);
  }
  parts.push(`- **Dogs Available:** ${org.total_dogs}`);
  if (org.new_this_week > 0) {
    parts.push(`- **New This Week:** ${org.new_this_week}`);
  }
  if (org.ships_to.length > 0) {
    parts.push(`- **Ships To:** ${org.ships_to.join(", ")}`);
  }
  if (org.website_url) {
    parts.push(`- **Website:** ${org.website_url}`);
  }
  parts.push("");

  return parts.join("\n");
}

export function formatOrganizationsListMarkdown(orgs: Organization[]): string {
  if (orgs.length === 0) {
    return "No organizations found matching your criteria.";
  }

  const parts: string[] = [];
  parts.push(`# Rescue Organizations (${orgs.length})`);
  parts.push("");

  for (const org of orgs) {
    parts.push(formatOrganizationMarkdown(org));
    parts.push("---");
    parts.push("");
  }

  return truncateIfNeeded(parts.join("\n"));
}

export function formatStatisticsMarkdown(stats: Statistics): string {
  const parts: string[] = [];

  // Calculate derived stats
  const newThisWeek = stats.organizations.reduce((sum, org) => sum + org.new_this_week, 0);
  const totalCountries = stats.countries.length;

  parts.push("# Rescue Dogs Statistics");
  parts.push("");
  parts.push("## Overview");
  parts.push("");
  parts.push(`- **Available Dogs:** ${stats.total_dogs.toLocaleString()}`);
  parts.push(`- **Rescue Organizations:** ${stats.total_organizations}`);
  parts.push(`- **Rescues Based In:** ${totalCountries} countries`);
  parts.push(`- **New This Week:** ${newThisWeek}`);
  parts.push("");

  if (stats.dog_locations?.length) {
    parts.push("## Where the Dogs Are");
    parts.push("");
    for (const { code, count } of stats.dog_locations) {
      parts.push(`- **${code}:** ${count} dogs`);
    }
    const unknown =
      stats.total_dogs - stats.dog_locations.reduce((sum, { count }) => sum + count, 0);
    if (unknown > 0) parts.push(`- Not recorded: ${unknown} dogs`);
    parts.push("");
  }

  if (stats.countries.length > 0) {
    parts.push("## Dogs by the Rescue's Home Country");
    parts.push("");
    for (const country of stats.countries.slice(0, DISPLAY_LIMITS.MAX_STATS_COUNTRIES)) {
      parts.push(`- **${country.country}:** ${country.count} dogs`);
    }
    parts.push("");
  }

  if (stats.organizations.length > 0) {
    parts.push("## Top Organizations");
    parts.push("");
    for (const org of stats.organizations.slice(0, DISPLAY_LIMITS.MAX_STATS_ORGANIZATIONS)) {
      parts.push(`- **${org.name}** (${org.country}): ${org.dog_count} dogs`);
    }
    parts.push("");
  }

  parts.push("*Data from rescuedogs.me - European & UK rescue dog aggregator*");

  return parts.join("\n");
}

// A count is a yes the profile records; "known" is how many profiles answer
// at all, so a low count over a low known reads as missing data, not a no.
const LIFESTYLE_LABELS: ReadonlyArray<[keyof LifestyleCounts, string]> = [
  ["good_with_kids", "Good with children"],
  ["good_with_dogs", "Good with dogs"],
  ["good_with_cats", "Good with cats"],
  ["first_time_friendly", "Suits first-time owners"],
  ["energy_low", "Low energy"],
  ["energy_medium", "Medium energy"],
  ["energy_high", "High energy"],
];

export function formatFilterCountsMarkdown(counts: FilterCountsResponse): string {
  const parts: string[] = [];

  parts.push("# Available Filter Options");
  parts.push("");
  if (counts.total !== undefined) {
    parts.push(`**Matching dogs:** ${counts.total}`);
    parts.push("");
  }

  if (counts.size_options.length > 0) {
    parts.push("## Size");
    for (const opt of counts.size_options) {
      parts.push(`- ${opt.label}: ${opt.count} dogs`);
    }
    parts.push("");
  }

  if (counts.age_options.length > 0) {
    parts.push("## Age");
    for (const opt of counts.age_options) {
      parts.push(`- ${opt.label}: ${opt.count} dogs`);
    }
    parts.push("");
  }

  if (counts.sex_options.length > 0) {
    parts.push("## Sex");
    for (const opt of counts.sex_options) {
      parts.push(`- ${opt.label}: ${opt.count} dogs`);
    }
    parts.push("");
  }

  if (counts.available_country_options.length > 0) {
    parts.push("## Available To (Countries)");
    // Sort countries by count (descending) to show most relevant first
    // This ensures UK appears prominently if many dogs ship there
    const sortedCountries = [...counts.available_country_options].sort(
      (a, b) => b.count - a.count
    );
    for (const opt of sortedCountries.slice(0, DISPLAY_LIMITS.MAX_FILTER_COUNTRIES)) {
      parts.push(`- ${opt.label}: ${opt.count} dogs`);
    }
    if (sortedCountries.length > DISPLAY_LIMITS.MAX_FILTER_COUNTRIES) {
      parts.push(`- *...and ${sortedCountries.length - DISPLAY_LIMITS.MAX_FILTER_COUNTRIES} more countries*`);
    }
    parts.push("");
  }

  if (counts.location_country_options.length > 0) {
    parts.push("## Where the Dogs Are (location_country)");
    for (const opt of counts.location_country_options) {
      parts.push(`- ${opt.label}: ${opt.count} dogs`);
    }
    parts.push("");
  }

  if (counts.organization_options.length > 0) {
    parts.push("## Organizations (organization_id)");
    for (const opt of counts.organization_options.slice(0, DISPLAY_LIMITS.MAX_FILTER_ORGANIZATIONS)) {
      parts.push(`- ${opt.label} (${opt.value}): ${opt.count} dogs`);
    }
    parts.push("");
  }

  if (counts.lifestyle) {
    parts.push("## Lifestyle");
    for (const [key, label] of LIFESTYLE_LABELS) {
      const { count, known } = counts.lifestyle[key];
      parts.push(`- ${label}: ${count} dogs (${known} have this recorded)`);
    }
    parts.push("");
  }

  if (counts.breed_options.length > 0) {
    parts.push("## Top Breeds");
    for (const opt of counts.breed_options.slice(0, DISPLAY_LIMITS.MAX_FILTER_BREEDS)) {
      parts.push(`- ${opt.label}: ${opt.count} dogs`);
    }
    parts.push("");
  }

  return truncateIfNeeded(parts.join("\n"));
}

function formatEnumValue(value: string): string {
  return value
    .split("_")
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(" ");
}