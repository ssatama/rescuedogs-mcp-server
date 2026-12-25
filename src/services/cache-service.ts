import NodeCache from "node-cache";
import { CACHE_MAX_KEYS, CACHE_TTL } from "../constants.js";

type CacheKey =
  | "breed_stats"
  | "statistics"
  | "organizations"
  | `filter_counts:${string}`
  | `breed_suggestions:${string}`;

export class CacheService {
  // One entry per kind of data, shared by all callers
  private cache: NodeCache;
  // Entries per search or photo, which callers choose. Bounded, and apart so
  // that they can't crowd out the shared ones or each other
  private lookups: NodeCache;
  private images: NodeCache;

  constructor() {
    // Default TTL of 10 minutes, check for expired keys every 2 minutes
    this.cache = new NodeCache({
      stdTTL: CACHE_TTL.STATISTICS / 1000,
      checkperiod: 120,
      useClones: false,
    });
    this.lookups = new NodeCache({
      stdTTL: CACHE_TTL.FILTER_COUNTS / 1000,
      checkperiod: 120,
      useClones: false,
    });
    this.images = new NodeCache({
      stdTTL: CACHE_TTL.IMAGES / 1000,
      checkperiod: 120,
    });
  }

  /**
   * Stores an entry, dropping the oldest when there are `max`. node-cache's own
   * maxKeys throws instead, even when replacing an entry.
   */
  private storeBounded(
    cache: NodeCache,
    max: number,
    key: string,
    value: unknown,
    ttlMs: number
  ): void {
    if (!cache.has(key)) {
      const keys = cache.keys();
      if (keys.length >= max) cache.del(keys[0]!);
    }
    cache.set(key, value, ttlMs / 1000);
  }

  private cacheFor(key: CacheKey): NodeCache {
    return key.includes(":") ? this.lookups : this.cache;
  }

  get<T>(key: CacheKey): T | undefined {
    return this.cacheFor(key).get<T>(key);
  }

  set<T>(key: CacheKey, value: T, ttlMs: number = CACHE_TTL.STATISTICS): void {
    const cache = this.cacheFor(key);
    if (cache === this.lookups) {
      this.storeBounded(cache, CACHE_MAX_KEYS.LOOKUPS, key, value, ttlMs);
    } else {
      cache.set(key, value, ttlMs / 1000);
    }
  }

  has(key: CacheKey): boolean {
    return this.cacheFor(key).has(key);
  }

  delete(key: CacheKey): void {
    this.cacheFor(key).del(key);
  }

  flush(): void {
    this.cache.flushAll();
    this.lookups.flushAll();
    this.images.flushAll();
  }

  getStats(): NodeCache.Stats {
    return this.cache.getStats();
  }

  // Convenience methods with built-in TTL
  getBreedStats<T>(): T | undefined {
    return this.get<T>("breed_stats");
  }

  setBreedStats<T>(stats: T): void {
    this.set("breed_stats", stats, CACHE_TTL.BREEDS);
  }

  getStatistics<T>(): T | undefined {
    return this.get<T>("statistics");
  }

  setStatistics<T>(stats: T, ttlMs: number = CACHE_TTL.STATISTICS): void {
    this.set("statistics", stats, ttlMs);
  }

  getOrganizations<T>(): T | undefined {
    return this.get<T>("organizations");
  }

  setOrganizations<T>(orgs: T): void {
    this.set("organizations", orgs, CACHE_TTL.ORGANIZATIONS);
  }

  getFilterCounts<T>(filterHash: string): T | undefined {
    return this.get<T>(`filter_counts:${filterHash}`);
  }

  setFilterCounts<T>(filterHash: string, counts: T): void {
    this.set(`filter_counts:${filterHash}`, counts, CACHE_TTL.FILTER_COUNTS);
  }

  getBreedSuggestions<T>(breed: string): T | undefined {
    return this.get<T>(`breed_suggestions:${breed}`);
  }

  setBreedSuggestions<T>(breed: string, suggestions: T): void {
    this.set(`breed_suggestions:${breed}`, suggestions, CACHE_TTL.BREEDS);
  }

  getImage(url: string): string | undefined {
    return this.images.get<string>(url);
  }

  setImage(url: string, base64Data: string): void {
    this.storeBounded(this.images, CACHE_MAX_KEYS.IMAGES, url, base64Data, CACHE_TTL.IMAGES);
  }
}

export const cacheService = new CacheService();
