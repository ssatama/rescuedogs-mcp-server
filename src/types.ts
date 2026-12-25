export interface Dog {
  id: number;
  slug: string;
  name: string;
  animal_type: string;
  breed: string | null;
  standardized_breed: string | null;
  breed_group: string | null;
  primary_breed: string | null;
  secondary_breed: string | null;
  breed_type: string | null;
  breed_slug: string | null;
  age_text: string | null;
  age_min_months: number | null;
  age_max_months: number | null;
  sex: string | null;
  size: string | null;
  standardized_size: string | null;
  status: string;
  // False once the rescue stops listing the dog; its page and record stay
  active?: boolean;
  primary_image_url: string | null;
  adoption_url: string;
  organization_id: number;
  external_id: string | null;
  language: string;
  properties: Record<string, unknown>;
  dog_profiler_data: DogProfilerData | null;
  created_at: string;
  updated_at: string;
  last_scraped_at: string | null;
  availability_confidence: string;
  organization: Organization | null;
  // The gallery in the rescue's order: all photos on the dog endpoint, the
  // first three in lists. Width and height are unknown for older photos.
  images?: DogImage[];
}

interface DogImage {
  url: string;
  width?: number | null;
  height?: number | null;
}

export interface DogProfilerData {
  tagline?: string | null;
  description?: string | null;
  personality_traits?: string[] | null;
  favorite_activities?: string[] | null;
  unique_quirk?: string | null;
  special_needs?: string | null;
  medical_needs?: string | null;
  energy_level?: EnergyLevel | null;
  home_type?: HomeType | null;
  yard_required?: boolean | null;
  experience_level?: ExperienceLevel | null;
  sociability?: string | null;
  trainability?: string | null;
  exercise_needs?: string | null;
  grooming_needs?: string | null;
  good_with_children?: Compatibility | null;
  good_with_dogs?: Compatibility | null;
  good_with_cats?: Compatibility | null;
  // 0-1 per field; see assessedProfile
  confidence_scores?: Record<string, unknown> | null;
}

export interface Organization {
  id: number;
  slug: string;
  name: string;
  website_url: string;
  description: string;
  country: string;
  city: string;
  logo_url: string | null;
  social_media: Record<string, string>;
  active: boolean;
  ships_to: string[];
  service_regions: ServiceRegion[];
  adoption_fees: AdoptionFees | null;
  established_year: number | null;
  total_dogs: number;
  new_this_week: number;
  created_at: string;
  updated_at: string;
}

interface ServiceRegion {
  country: string;
  region: string;
}

// Verified against all 11 organizations: the API returns currency and
// usual_fee. There is no amount or notes field.
export interface AdoptionFees {
  currency?: string;
  usual_fee?: number;
}

export interface BreedStats {
  total_dogs: number;
  unique_breeds: number;
  purebred_count: number;
  crossbreed_count: number;
  breed_groups: BreedGroupCount[];
  /** Breeds with at least 3 dogs, most dogs first. */
  qualifying_breeds: QualifyingBreed[];
  /** The rarer breeds, by name and count alone. */
  other_breeds?: BreedCount[];
}

export interface BreedCount {
  primary_breed: string;
  count: number;
}

interface BreedGroupCount {
  name: string;
  count: number;
}

export interface QualifyingBreed {
  primary_breed: string;
  breed_slug: string;
  breed_type: string;
  breed_group: string;
  count: number;
  average_age_months: number;
  organization_count: number;
  organizations: string[];
  age_distribution: AgeDistribution;
  size_distribution: SizeDistribution;
  sex_distribution: SexDistribution;
  personality_traits: string[];
  experience_distribution: ExperienceDistribution;
  personality_metrics: PersonalityMetrics;
}

interface AgeDistribution {
  puppy: number;
  young: number;
  adult: number;
  senior: number;
}

interface SizeDistribution {
  tiny: number;
  small: number;
  medium: number;
  large: number;
  xlarge: number;
}

interface SexDistribution {
  male: number;
  female: number;
}

interface ExperienceDistribution {
  first_time_ok: number;
  some_experience: number;
  experienced: number;
}

interface PersonalityMetrics {
  energy_level: MetricValue;
  affection: MetricValue;
  trainability: MetricValue;
  independence: MetricValue;
}

interface MetricValue {
  percentage: number;
  label: string;
}

interface CountryStats {
  country: string;
  count: number;
}

export interface LocationCount {
  code: string;
  count: number;
}

interface OrganizationStats {
  id: number;
  name: string;
  slug: string;
  dog_count: number;
  new_this_week: number;
  logo_url: string | null;
  country: string;
  city: string;
  ships_to: string[];
  service_regions: string[];
  social_media: Record<string, string>;
  website_url: string;
  description: string;
}

export interface Statistics {
  /** Added from another endpoint; absent if that one failed */
  dog_locations?: LocationCount[];
  total_dogs: number;
  total_organizations: number;
  countries: CountryStats[];
  organizations: OrganizationStats[];
}

/** API filters, by their query parameter names. */
export interface DogFilters {
  search?: string;
  breed?: string;
  primary_breed?: string;
  breed_group?: string;
  standardized_size?: string;
  age_category?: string;
  sex?: string;
  energy_level?: string;
  energy?: string;
  home_type?: string;
  experience_level?: string;
  available_to_country?: string;
  location_country?: string;
  organization_id?: number;
  good_with_kids?: boolean;
  good_with_dogs?: boolean;
  good_with_cats?: boolean;
}

interface FilterOption {
  value: string;
  label: string;
  count: number;
}

interface LifestyleCount {
  count: number;
  known: number;
}

export interface LifestyleCounts {
  good_with_kids: LifestyleCount;
  good_with_dogs: LifestyleCount;
  good_with_cats: LifestyleCount;
  first_time_friendly: LifestyleCount;
  energy_low: LifestyleCount;
  energy_medium: LifestyleCount;
  energy_high: LifestyleCount;
}

export interface FilterCountsResponse {
  total?: number;
  size_options: FilterOption[];
  age_options: FilterOption[];
  sex_options: FilterOption[];
  breed_options: FilterOption[];
  organization_options: FilterOption[];
  location_country_options: FilterOption[];
  available_country_options: FilterOption[];
  lifestyle?: LifestyleCounts | null;
}

// Enum types for profiler data
type EnergyLevel = "low" | "medium" | "high" | "very_high";
type HomeType = "apartment_ok" | "house_preferred" | "house_required";
type ExperienceLevel =
  | "first_time_ok"
  | "some_experience"
  | "experienced_only";
export type ImagePreset = "thumbnail" | "medium";
// Values observed across the live catalogue. "older_children", "selective" and
// "with_training" are real qualified answers, not variants of "unknown".
export type Compatibility =
  | "yes"
  | "no"
  | "unknown"
  | "older_children"
  | "selective"
  | "with_training";

export interface BreedSuggestion {
  name: string;
  slug: string;
  count: number;
  matched_synonym: string | null;
}

interface ValidationIssue {
  loc?: Array<string | number>;
  msg?: string;
}

export interface ApiError {
  // FastAPI sends a list of issues for a 422, a string otherwise
  detail: string | ValidationIssue[];
  error_code: string;
  status_code: number;
}
