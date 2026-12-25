import { z } from "zod";

/**
 * Output schemas for structured tool results.
 *
 * Declaring one obliges every non-error return path to carry
 * `structuredContent`; the SDK throws otherwise. Text content is still
 * returned alongside, so clients that ignore structured output are unaffected.
 *
 * These mirror the projected shapes in services/projection.ts rather than the
 * raw API records - the same allowlist, so nothing internal leaks here either.
 */

// Deliberately not an enum. These values come from the API's LLM profiler, and
// two of them ("older_children", "selective") only turned up after sampling
// 600 dogs; "with_training" appeared later, in November 2026. A strict enum
// would turn the next unseen value into a protocol error for the whole call
// rather than one odd field.
const CompatibilitySchema = z
  .string()
  .describe('Usually "yes", "no", "unknown", "older_children", "selective" or "with_training"');

const ProfileSchema = z
  .object({
    tagline: z.string().optional(),
    description: z.string().optional(),
    personality_traits: z.array(z.string()).optional(),
    favorite_activities: z.array(z.string()).optional(),
    unique_quirk: z.string().optional(),
    special_needs: z.string().optional(),
    medical_needs: z.string().optional(),
    energy_level: z.string().optional(),
    exercise_needs: z.string().optional(),
    home_type: z.string().optional(),
    experience_level: z.string().optional(),
    sociability: z.string().optional(),
    trainability: z.string().optional(),
    grooming_needs: z.string().optional(),
    good_with_children: CompatibilitySchema.optional(),
    good_with_dogs: CompatibilitySchema.optional(),
    good_with_cats: CompatibilitySchema.optional(),
  })
  .describe("AI-generated personality profile derived from the listing text; what it doesn't say is left out");

const OrganizationSchema = z.object({
  id: z.number().int().describe("Use as organization_id when searching"),
  name: z.string(),
  description: z.string().optional(),
  country: z.string().optional(),
  city: z.string().optional(),
  website_url: z.string().optional(),
  ships_to: z.array(z.string()).optional().describe("ISO codes it adopts to"),
  adoption_fees: z
    .object({
      currency: z.string().optional(),
      usual_fee: z.number().optional(),
    })
    .optional()
    .describe("Typical adoption fee. Confirm with the organization."),
  total_dogs: z.number().int().optional(),
  new_this_week: z.number().int().optional(),
});

const DogSchema = z.object({
  slug: z.string().describe("Pass to rescuedogs_get_dog_details"),
  name: z.string(),
  available: z
    .boolean()
    .describe("false when the rescue no longer lists the dog: do not present it as adoptable"),
  status: z.string().optional().describe("e.g. available, reserved, adopted, unknown"),
  breed: z.string().optional(),
  breed_group: z.string().optional(),
  age_text: z.string().optional(),
  age_min_months: z.number().optional(),
  age_max_months: z.number().optional(),
  sex: z.string().optional(),
  size: z.string().optional(),
  location_country: z.string().optional().describe("Country the dog is in now; often not the rescue's own"),
  listed_on: z.string().optional().describe("Date first listed"),
  rescuedogs_url: z.string(),
  // Nullable on purpose: toPublicDog keeps this field even when upstream sends
  // null, and a required schema would fail the whole page over one bad record.
  adoption_url: z
    .string()
    .nullish()
    .describe("The rescue's own adoption page, where applications are made"),
  primary_image_url: z.string().optional(),
  photo_urls: z
    .array(z.string())
    .optional()
    .describe(
      "Every photo of the dog, in the rescue's order"
    ),
  profile: ProfileSchema.optional(),
  organization: OrganizationSchema.optional(),
});

const FilterOptionSchema = z.object({
  value: z.string(),
  label: z.string(),
  count: z.number().int(),
});

const DogSummarySchema = z.object({
  slug: z.string().describe("Pass to rescuedogs_get_dog_details for the full profile"),
  name: z.string(),
  breed: z.string().optional(),
  age_text: z.string().optional(),
  sex: z.string().optional(),
  size: z.string().optional(),
  location_country: z.string().optional().describe("Country the dog is in now"),
  listed_on: z.string().optional(),
  rescuedogs_url: z.string(),
  adoption_url: z.string().nullish(),
  tagline: z.string().optional(),
  energy_level: z.string().optional(),
  experience_level: z.string().optional(),
  organization: z.string().optional(),
  organization_id: z.number().int().optional(),
});

const BreedMatchSchema = z
  .object({
    requested: z.string(),
    matched: z.string().optional().describe("Listed breed the filter used; absent if none or several fit"),
    similar: z.array(z.string()).describe("Other listed breeds it could mean; not a match"),
    note: z.string().optional(),
  })
  .optional()
  .describe("How the breed filter was read");

const MatchNotesSchema = z.array(z.string()).optional();

export const SearchDogsOutputSchema = z.object({
  note: z.string().optional().describe("How the query was read, when that is in doubt"),
  breed_match: BreedMatchSchema,
  total: z.number().int().optional().describe("Dogs matching the search; absent if they couldn't be counted in time"),
  count: z.number().int().describe("Dogs returned by this call"),
  has_more: z.boolean().describe("Whether increasing offset may return more"),
  dogs: z.array(
    DogSummarySchema.extend({
      match_notes: MatchNotesSchema.describe(
        "Where a filter let through a qualified or unknown answer, such as older children only; tell the adopter"
      ),
    })
  ),
});

export const MatchPreferencesOutputSchema = z.object({
  count: z.number().int(),
  incomplete: z
    .boolean()
    .optional()
    .describe("true when part of the search failed, so there may be more or better matches"),
  matched_criteria: z
    .object({
      home_type: z.string(),
      energy_level: z
        .string()
        .describe('Profile energy level; "high" also matches very_high dogs'),
      experience_level: z
        .string()
        .describe("Dogs that need less experience are included too"),
      good_with_kids: z.boolean().optional(),
      good_with_dogs: z.boolean().optional(),
      good_with_cats: z.boolean().optional(),
    })
    .describe("The ideal dog for the stated lifestyle; \"any\" where it sets no limit. match_notes say where a dog differs"),
  dogs: z
    .array(
      DogSummarySchema.extend({
        match_notes: MatchNotesSchema.describe(
          "What falls short of the stated lifestyle; tell the adopter"
        ),
      })
    )
    .describe("Best matches first"),
});

export const GetDogDetailsOutputSchema = z.object({ dog: DogSchema });

export const ListOrganizationsOutputSchema = z.object({
  count: z.number().int(),
  organizations: z.array(OrganizationSchema),
});

export const GetStatisticsOutputSchema = z.object({
  total_dogs: z.number().int(),
  total_organizations: z.number().int(),
  new_this_week: z.number().int(),
  dog_locations: z
    .array(z.object({ country: z.string(), count: z.number().int() }))
    .optional()
    .describe("Dogs by the country they are in, where recorded"),
  countries: z
    .array(z.object({ country: z.string(), count: z.number().int() }))
    .describe("Dogs by the country their rescue is based in, not where the dogs are"),
  organizations: z.array(
    z.object({
      id: z.number().int(),
      name: z.string(),
      country: z.string().nullish(),
      dog_count: z.number().int(),
    })
  ),
});

export const ListBreedsOutputSchema = z.object({
  total_dogs: z.number().int().describe("Dogs in the breeds matching the filters; dogs of unknown breed are not counted"),
  unique_breeds: z.number().int().describe("Breeds matching the filters, rare ones included; limit may cut the breeds list"),
  breeds: z.array(
    z.object({
      primary_breed: z.string(),
      breed_slug: z.string(),
      breed_group: z.string().optional(),
      breed_type: z.string().optional(),
      count: z.number().int(),
      organization_count: z.number().int().optional(),
      personality_traits: z.array(z.string()).optional(),
    })
  ),
  rare_breeds: z
    .array(z.object({ primary_breed: z.string(), count: z.number().int() }))
    .optional()
    .describe("Breeds with 1 or 2 dogs. Absent with breed_group, as their group isn't known"),
});

const LifestyleCountSchema = z.object({
  count: z.number().int().describe("Dogs the filter would show"),
  known: z.number().int().describe("Dogs whose profile records this at all"),
});

export const GetFilterCountsOutputSchema = z.object({
  breed_match: BreedMatchSchema,
  total: z
    .number()
    .int()
    .optional()
    .describe("Dogs matching every current filter"),
  lifestyle: z
    .object({
      good_with_kids: LifestyleCountSchema,
      good_with_dogs: LifestyleCountSchema,
      good_with_cats: LifestyleCountSchema,
      first_time_friendly: LifestyleCountSchema,
      energy_low: LifestyleCountSchema,
      energy_medium: LifestyleCountSchema,
      energy_high: LifestyleCountSchema,
    })
    .optional()
    .describe("Counts for the compatibility, first-time owner and energy filters, given the current filters"),
  size_options: z.array(FilterOptionSchema),
  age_options: z.array(FilterOptionSchema),
  sex_options: z.array(FilterOptionSchema),
  breed_options: z.array(FilterOptionSchema),
  organization_options: z.array(FilterOptionSchema),
  available_country_options: z
    .array(FilterOptionSchema)
    .describe("Countries a dog can be adopted to, most available first"),
  location_country_options: z
    .array(FilterOptionSchema)
    .describe("Countries dogs are currently located in"),
});

export const GetAdoptionGuideOutputSchema = z.object({
  topic: z.string(),
  country: z.string().optional(),
  guide: z.string().describe("Markdown guide content"),
});
