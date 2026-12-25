import { apiClient } from "./api-client.js";
import { cacheService } from "./cache-service.js";
import type { DogFilters, FilterCountsResponse } from "../types.js";

/** Filter counts for a set of filters, through the cache. */
export async function getFilterCounts(filters: DogFilters, quick = false): Promise<FilterCountsResponse> {
  // Deterministic cache key: the filters actually sent, sorted, unset dropped
  const key = JSON.stringify(
    Object.fromEntries(
      Object.entries(filters)
        .filter(([, value]) => value)
        .sort(([a], [b]) => a.localeCompare(b))
    )
  );
  const cached = cacheService.getFilterCounts<FilterCountsResponse>(key);
  if (cached) return cached;
  const counts = await apiClient.getFilterCounts(filters, quick);
  cacheService.setFilterCounts(key, counts);
  return counts;
}
