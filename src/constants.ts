export const API_BASE_URL =
  process.env.RESCUEDOGS_API_URL || "https://api.rescuedogs.me";

export const CHARACTER_LIMIT = 25000;

/** The most breeds the API suggests at once. */
export const MAX_BREED_SUGGESTIONS = 10;

export const CACHE_TTL = {
  BREEDS: 10 * 60 * 1000, // 10 minutes
  STATISTICS: 10 * 60 * 1000, // 10 minutes
  ORGANIZATIONS: 10 * 60 * 1000, // 10 minutes
  FILTER_COUNTS: 5 * 60 * 1000, // 5 minutes
  IMAGES: 30 * 60 * 1000, // 30 minutes
  INCOMPLETE: 60 * 1000, // 1 minute, for an answer that is missing an extra
} as const;

// The server is public, so nothing a caller chooses may grow memory without
// end. A 640 px photo is about 100 KB as base64.
export const CACHE_MAX_KEYS = {
  LOOKUPS: 2000,
  IMAGES: 300,
} as const;

/**
 * Pre-generated WebP variant widths on images.rescuedogs.me (rescue-dog-aggregator
 * utils/image_variants.py). Each image has <key>_w{320,640,1200}.webp; there is no
 * on-demand resizing (Cloudflare bills each transformation).
 */
export const IMAGE_VARIANT_WIDTHS = {
  thumbnail: 320,
  medium: 640,
} as const;

export const IMAGE_BASE_URL =
  process.env.RESCUEDOGS_IMAGE_URL || "https://images.rescuedogs.me";

export const DISPLAY_LIMITS = {
  MAX_IMAGES: 5,
  MAX_BREED_TRAITS: 3,
  MAX_STATS_COUNTRIES: 8,
  MAX_STATS_ORGANIZATIONS: 5,
  MAX_FILTER_COUNTRIES: 15,
  MAX_FILTER_BREEDS: 10,
  MAX_FILTER_ORGANIZATIONS: 20,
} as const;

// Guards a public, unauthenticated endpoint that fronts the rescuedogs API.
//
// Deliberately generous. Hosted MCP clients egress from small shared IP pools,
// so a per-IP bucket is really a per-client bucket shared by every user behind
// it, and an agentic search loop can burn a dozen tool calls in one turn. These
// ceilings are set to stop a scraper hammering the backend, not to ration
// normal use; the response cache absorbs most repeat traffic below them.
export const RATE_LIMITS = {
  BURST: 120,
  BURST_WINDOW_MS: 60 * 1000,
  SUSTAINED: 3000,
  SUSTAINED_WINDOW_MS: 60 * 60 * 1000,
} as const;

// Wait before trying a failed API request once more
export const RETRY_DELAY_MS = 1000;

// How long a finished answer waits for something it can do without. Counting
// the dogs for a profile filter takes the API up to 2.6 seconds.
export const EXTRA_GRACE_MS = 1000;
export const COUNT_GRACE_MS = 3000;
