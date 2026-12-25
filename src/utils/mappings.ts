// Age category mapping: MCP uses lowercase, backend expects capitalized
export const AGE_CATEGORY_MAP: Record<string, string> = {
  puppy: "Puppy",
  young: "Young",
  adult: "Adult",
  senior: "Senior",
};

// Sex mapping: MCP schema uses lowercase, backend expects capitalized
export const SEX_MAP: Record<string, string> = {
  male: "Male",
  female: "Female",
};

// The API has one size scale, Small to XLarge: it folded Tiny into Small, and
// a Tiny filter alone matches only the few dogs still stored so. The site
// labels XLarge "Giant", so a caller may send that too.
export function normalizeSize(size: string | undefined): string | undefined {
  if (size === "Tiny") return "Small";
  if (size === "Giant") return "XLarge";
  return size;
}

// The site's size labels: Tiny is shown as Small and XLarge as Giant
export function sizeLabel(size: string): string {
  const normalized = normalizeSize(size)!;
  return normalized === "XLarge" ? "Giant" : normalized;
}

// A "high" energy request goes as the API's band, which also takes very_high
// dogs, as the site's filter and the filter counts' energy_high do. Other
// levels match exactly.
export function energyFilter(
  level: string | undefined
): { energy?: string; energy_level?: string } {
  return level === "high" ? { energy: level } : { energy_level: level };
}

// Sort mapping: MCP uses plain names, backend expects its sort keys. Note the
// API's own "oldest" means listed longest ago; the MCP's "oldest" is by age.
export const SORT_MAP: Record<string, string> = {
  recommended: "recommended",
  newest: "newest",
  waiting_longest: "oldest",
  youngest: "age-asc",
  oldest: "age-desc",
};

// Lifestyle answers: the energy levels that suit an activity level, best first
export const ENERGY_PREFERENCE: Record<string, readonly string[]> = {
  sedentary: ["low", "medium"],
  moderate: ["medium", "low"],
  active: ["high", "medium"],
  very_active: ["very_high", "high"],
};

// Owners can take a dog that asks for less experience than they have. An
// experienced one can take any, so nothing is filtered (undefined), which also
// keeps dogs whose needed experience isn't recorded.
export const EXPERIENCE_ACCEPTED: Record<string, ReadonlyArray<string | undefined>> = {
  first_time: ["first_time_ok"],
  some: ["some_experience", "first_time_ok"],
  experienced: [undefined],
};

// Country code normalization: backend stores "UK", ISO standard is "GB"
export function normalizeCountryForApi(
  code: string | undefined
): string | undefined {
  if (!code) return undefined;
  const upper = code.toUpperCase();
  return upper === "GB" ? "UK" : upper;
}
