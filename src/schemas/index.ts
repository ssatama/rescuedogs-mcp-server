import { z } from "zod";

/**
 * An optional enum that accepts any letter case and passes on the canonical
 * spelling. Blank means "not set", which some clients send for unused fields.
 */
function caseInsensitiveEnum<const T extends readonly [string, ...string[]]>(values: T) {
  return z.preprocess(
    (input) => {
      if (typeof input !== "string") return input;
      const text = input.trim().toLowerCase();
      if (text === "") return undefined;
      return values.find((v) => v.toLowerCase() === text) ?? input;
    },
    z.enum(values).optional()
  );
}

export const BREED_GROUPS = [
  "Designer/Hybrid",
  "Guardian",
  "Herding",
  "Hound",
  "Mixed",
  "Non-Sporting",
  "Sporting",
  "Terrier",
  "Toy",
  "Working",
] as const;

const SizeEnum = caseInsensitiveEnum(["Tiny", "Small", "Medium", "Large", "XLarge", "Giant"]);
const AgeCategoryEnum = caseInsensitiveEnum(["puppy", "young", "adult", "senior"]);
const BreedGroupEnum = caseInsensitiveEnum(BREED_GROUPS);
// Blank means "not set" here too
const CountryCode = z
  .string()
  .regex(/^([A-Za-z]{2})?$/, "Use a two-letter ISO country code, such as GB or DE");
const BreedName = z.string().trim().max(100);
const SortEnum = z.enum([
  "recommended",
  "newest",
  "waiting_longest",
  "youngest",
  "oldest",
]);
const SexEnum = caseInsensitiveEnum(["male", "female"]);
const EnergyLevelEnum = z.enum(["low", "medium", "high", "very_high"]);
const ExperienceLevelEnum = z.enum([
  "first_time_ok",
  "some_experience",
  "experienced_only",
]);
const HomeTypeEnum = z.enum([
  "apartment_ok",
  "house_preferred",
  "house_required",
]);
const ResponseFormatEnum = z.enum(["markdown", "json"]);
const ImagePresetEnum = z.enum(["thumbnail", "medium"]);

export const SearchDogsInputSchema = z
  .object({
    query: z
      .string()
      .trim()
      .optional()
      .describe("Text search in dog names and breeds. Descriptions are not searched"),
    breed: BreedName.optional().describe(
      "Filter by breed: a name from rescuedogs_list_breeds, part of one or a synonym (e.g., 'Labrador', 'GSD', 'Mixed'). breed_match in the result says how it was read"
    ),
    breed_group: BreedGroupEnum.optional().describe(
      "Filter by breed group. These are not FCI groups"
    ),
    size: SizeEnum.optional().describe(
      "Filter by size: Small, Medium or Large. Giant breeds are listed as Large; XLarge (also accepted as Giant) is rarely used, so check rescuedogs_get_filter_counts before relying on it. Tiny is searched as Small."
    ),
    age_category: AgeCategoryEnum.optional().describe(
      "Filter by age category: puppy (0-12 months), young (1-3 years), adult (3-8 years), senior (8+ years)"
    ),
    sex: SexEnum.optional().describe("Filter by sex"),
    energy_level: EnergyLevelEnum.optional().describe(
      "Filter by energy level from LLM profiler data; high also matches very_high dogs"
    ),
    experience_level: ExperienceLevelEnum.optional().describe(
      "Filter by required owner experience level"
    ),
    home_type: HomeTypeEnum.optional().describe(
      "Filter by home type. Nearly all dogs are house_preferred, mostly as a guess, so this rarely helps. Dogs that match only by a guess carry a match_note"
    ),
    adoptable_to_country: CountryCode.optional().describe(
      "ISO code of the country the adopter lives in: only dogs that can go there (e.g., 'GB', 'IE', 'FR')"
    ),
    location_country: CountryCode.optional().describe(
      "ISO code of the country the dog is in now, for dogs that can be met in person or need no import. About 1 dog in 10 has none recorded and is left out"
    ),
    organization_id: z
      .number()
      .int()
      .min(1)
      .optional()
      .describe("Filter by specific rescue organization ID"),
    good_with_kids: z
      .boolean()
      .optional()
      .describe(
        "Set to true to filter for dogs good with children, including dogs suited to older children only. false applies no filter"
      ),
    good_with_dogs: z
      .boolean()
      .optional()
      .describe("Set to true to filter for dogs good with other dogs. false applies no filter"),
    good_with_cats: z
      .boolean()
      .optional()
      .describe("Set to true to filter for dogs good with cats. false applies no filter"),
    sort: SortEnum.optional().describe(
      "Result order: 'newest' listed (default), 'recommended' (mixes rescues), 'waiting_longest' (listed longest ago), 'youngest' or 'oldest' (by age)"
    ),
    limit: z
      .number()
      .int()
      .min(1)
      .max(50)
      .default(10)
      .describe("Number of results to return (1-50)"),
    offset: z
      .number()
      .int()
      .min(0)
      .default(0)
      .describe("Number of results to skip for pagination"),
    include_images: z
      .boolean()
      .default(false)
      .describe("Include dog photos in response (opt-in, increases response size). Images returned for up to 5 dogs."),
    image_preset: ImagePresetEnum.default("thumbnail").describe(
      "Image size preset: 'thumbnail' (320 px wide) or 'medium' (640 px wide)"
    ),
    response_format: ResponseFormatEnum.default("markdown").describe(
      "Response format: 'markdown' for human-readable or 'json' for structured data"
    ),
  })
  .strict();

export const GetDogDetailsInputSchema = z
  .object({
    slug: z
      .string()
      .trim()
      .min(1)
      .describe("Dog's URL-friendly slug (e.g., 'buddy-12345')"),
    include_image: z
      .boolean()
      .default(true)
      .describe("Include dog photo in response"),
    include_gallery: z
      .boolean()
      .default(false)
      .describe("With include_image, embed up to 5 photos from the dog's gallery instead of the main photo alone (larger response)"),
    image_preset: ImagePresetEnum.default("medium").describe(
      "Image size preset: 'thumbnail' (320 px wide) or 'medium' (640 px wide)"
    ),
    response_format: ResponseFormatEnum.default("markdown").describe(
      "Response format: 'markdown' for human-readable or 'json' for structured data"
    ),
  })
  .strict();

export const ListBreedsInputSchema = z
  .object({
    breed_group: z
      .string()
      .optional()
      .describe(
        "Filter by breed group. Valid values: Designer/Hybrid, Guardian, Herding, Hound, Mixed, Non-Sporting, Sporting, Terrier, Toy, Working."
      ),
    min_count: z
      .number()
      .int()
      .min(1)
      .default(1)
      .describe("Minimum number of dogs available for a breed to be included"),
    limit: z
      .number()
      .int()
      .min(1)
      .max(100)
      .default(20)
      .describe("Number of breeds to return"),
    response_format: ResponseFormatEnum.default("markdown").describe(
      "Response format: 'markdown' for human-readable or 'json' for structured data"
    ),
  })
  .strict();

export const GetStatisticsInputSchema = z
  .object({
    response_format: ResponseFormatEnum.default("markdown").describe(
      "Response format: 'markdown' for human-readable or 'json' for structured data"
    ),
  })
  .strict();

export const GetFilterCountsInputSchema = z
  .object({
    current_filters: z
      .object({
        breed: BreedName.optional().describe(
          "Breed name, read as in rescuedogs_search_dogs"
        ),
        breed_group: BreedGroupEnum.optional(),
        size: SizeEnum.optional().describe(
          "Giant breeds are listed as Large, XLarge (also accepted as Giant) is rarely used, and Tiny counts as Small"
        ),
        age_category: AgeCategoryEnum.optional().describe("Age category"),
        sex: SexEnum.optional().describe("Sex"),
        adoptable_to_country: CountryCode.optional().describe(
          "ISO code of the adopter's country (e.g., 'GB', 'IE')"
        ),
        location_country: CountryCode.optional().describe("ISO code of the country the dog is in"),
        organization_id: z.number().int().min(1).optional(),
        energy_level: EnergyLevelEnum.optional(),
        experience_level: ExperienceLevelEnum.optional(),
        home_type: HomeTypeEnum.optional(),
        good_with_kids: z
          .boolean()
          .optional()
          .describe("true counts only dogs good with children"),
        good_with_dogs: z
          .boolean()
          .optional()
          .describe("true counts only dogs good with other dogs"),
        good_with_cats: z
          .boolean()
          .optional()
          .describe("true counts only dogs good with cats"),
      })
      .strict()
      .optional()
      .describe("Current filter context to show remaining options"),
    response_format: ResponseFormatEnum.default("markdown").describe(
      "Response format: 'markdown' for human-readable or 'json' for structured data"
    ),
  })
  .strict();

export const ListOrganizationsInputSchema = z
  .object({
    country: CountryCode.optional().describe(
      "ISO code of the country the organization is based in (e.g., 'GB', 'ES', 'RO')"
    ),
    adoptable_to_country: CountryCode.optional().describe(
      "ISO code of the country the adopter lives in: only organizations that adopt to it"
    ),
    active_only: z
      .boolean()
      .default(true)
      .describe("Only return active organizations"),
    limit: z
      .number()
      .int()
      .min(1)
      .max(50)
      .default(20)
      .describe("Number of organizations to return"),
    response_format: ResponseFormatEnum.default("markdown").describe(
      "Response format: 'markdown' for human-readable or 'json' for structured data"
    ),
  })
  .strict();

const LivingSituationEnum = z.enum([
  "apartment",
  "house_small_garden",
  "house_large_garden",
  "rural",
]);
const ActivityLevelEnum = z.enum([
  "sedentary",
  "moderate",
  "active",
  "very_active",
]);
const ExperienceEnum = z.enum(["first_time", "some", "experienced"]);

export const MatchPreferencesInputSchema = z
  .object({
    living_situation: LivingSituationEnum.describe(
      "Your living situation for home type matching"
    ),
    activity_level: ActivityLevelEnum.describe(
      "Your activity level for energy matching"
    ),
    experience: ExperienceEnum.describe("Your dog ownership experience level"),
    has_children: z
      .boolean()
      .optional()
      .describe("true returns only dogs recorded as good with children, including dogs suited to older children only. false applies no filter, the same as omitting it"),
    has_other_dogs: z
      .boolean()
      .optional()
      .describe("true returns only dogs recorded as good with other dogs. false applies no filter, the same as omitting it"),
    has_cats: z
      .boolean()
      .optional()
      .describe("true returns only dogs recorded as good with cats. false applies no filter, the same as omitting it"),
    adoptable_to_country: CountryCode.optional().describe(
      "ISO country code where you can adopt (e.g., 'GB', 'IE')"
    ),
    limit: z
      .number()
      .int()
      .min(1)
      .max(20)
      .default(5)
      .describe("Number of matching dogs to return"),
    include_images: z
      .boolean()
      .default(false)
      .describe("Include dog photos in response. Images returned for up to 5 dogs."),
    response_format: ResponseFormatEnum.default("markdown").describe(
      "Response format: 'markdown' for human-readable or 'json' for structured data"
    ),
  })
  .strict();

const AdoptionGuideTopicEnum = z.enum([
  "overview",
  "transport",
  "fees",
  "requirements",
  "timeline",
]);

export const GetAdoptionGuideInputSchema = z
  .object({
    topic: AdoptionGuideTopicEnum.optional()
      .default("overview")
      .describe("Specific adoption topic to get information about"),
    country: z
      .string()
      .optional()
      .describe(
        "ISO code of the adopter's country. GB (or UK), IE, DE, FR and CH add country-specific rules; other codes return the general guide only"
      ),
  })
  .strict();
