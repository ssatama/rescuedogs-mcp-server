import { createRequire } from "node:module";
import { API_BASE_URL, MAX_BREED_SUGGESTIONS, RETRY_DELAY_MS } from "../constants.js";

const require = createRequire(import.meta.url);
const { version } = require("../../package.json") as { version: string };
import type {
  Dog,
  Organization,
  BreedStats,
  BreedSuggestion,
  DogFilters,
  LocationCount,
  Statistics,
  FilterCountsResponse,
  ApiError,
} from "../types.js";

const REQUEST_TIMEOUT = 10000; // 10 seconds
// One short try, for requests whose failure the caller can work around
const SUGGEST_TIMEOUT = 3000;
const QUICK_TIMEOUT = 6000;

/** The API's error detail as text; a 422 lists one issue per bad parameter. */
function detailText(detail: ApiError["detail"] | undefined): string | undefined {
  if (!Array.isArray(detail)) return detail;
  return detail
    .map(({ loc, msg }) => [loc?.at(-1), msg].filter(Boolean).join(": "))
    .join("; ");
}

/** The API answered, with an error status. */
class StatusError extends Error {
  constructor(
    readonly status: number,
    readonly detail: string | undefined
  ) {
    super(`API error (${status})`);
  }
}

/** Why fetch got no answer: "TIMEOUT" or a system code such as ENOTFOUND. */
function networkFailure(error: unknown): string | undefined {
  if (!(error instanceof Error)) return undefined;
  if (error.name === "TimeoutError") return "TIMEOUT";
  // fetch throws a bare TypeError, with the reason as its cause
  if (!(error instanceof TypeError) || !(error.cause instanceof Error)) return undefined;
  const { code, message } = error.cause as NodeJS.ErrnoException;
  return code === "UND_ERR_CONNECT_TIMEOUT" ? "TIMEOUT" : (code ?? message);
}

const RETRYABLE_FAILURES = ["TIMEOUT", "ENOTFOUND", "ECONNREFUSED"];

class ApiClient {
  private isRetryableError(error: unknown): boolean {
    if (error instanceof StatusError) return error.status === 429 || error.status >= 500;
    return RETRYABLE_FAILURES.includes(networkFailure(error) ?? "");
  }

  private async send<T>(path: string, timeout: number): Promise<T> {
    const url = new URL(API_BASE_URL.replace(/\/+$/, "") + path);
    const headers: Record<string, string> = {
      Accept: "application/json",
      "User-Agent": `rescuedogs-mcp-server/${version}`,
    };
    // fetch refuses a URL with credentials, and its error quotes them
    if (url.username || url.password) {
      const credentials = decodeURIComponent(`${url.username}:${url.password}`);
      headers.Authorization = `Basic ${Buffer.from(credentials).toString("base64")}`;
      url.username = url.password = "";
    }
    const response = await fetch(url, {
      headers,
      signal: AbortSignal.timeout(timeout),
    });
    if (!response.ok) {
      // A proxy in front of the API may answer in HTML
      const body = (await response.json().catch(() => undefined)) as ApiError | undefined;
      throw new StatusError(response.status, detailText(body?.detail));
    }
    return (await response.json()) as T;
  }

  private async request<T>(path: string, timeout = REQUEST_TIMEOUT, retry = true): Promise<T> {
    try {
      return await this.send<T>(path, timeout);
    } catch (error) {
      if (!retry || !this.isRetryableError(error)) throw this.handleError(error);
    }
    await new Promise((resolve) => setTimeout(resolve, RETRY_DELAY_MS));
    try {
      return await this.send<T>(path, timeout);
    } catch (error) {
      throw this.handleError(error);
    }
  }

  private handleError(error: unknown): Error {
    if (error instanceof StatusError) {
      const { status, detail } = error;
      if (status === 404) {
        return new Error(`Not found: ${detail || "The requested resource was not found"}`);
      }
      if (status === 422) {
        return new Error(`Invalid request: ${detail || "Validation error"}`);
      }
      if (status === 429) {
        return new Error("Rate limited: Too many requests. Please try again in a moment.");
      }
      if (status >= 500) {
        return new Error(
          "Server error: The rescue dogs API is temporarily unavailable. Please try again later."
        );
      }
      return new Error(detail || error.message);
    }

    const failure = networkFailure(error);
    if (failure === "TIMEOUT") {
      return new Error("Request timeout: The API took too long to respond. Please try again.");
    }
    if (failure === "ENOTFOUND" || failure === "ECONNREFUSED") {
      return new Error(
        "Connection error: Unable to reach the rescue dogs API. Please check your internet connection."
      );
    }
    if (failure) return new Error(`Network error: ${failure}`);

    return error instanceof Error ? error : new Error("An unexpected error occurred");
  }

  /** `quick` is one short try, for requests whose failure the caller can work around. */
  private get<T>(url: string, quick = false): Promise<T> {
    return quick ? this.request<T>(url, QUICK_TIMEOUT, false) : this.request<T>(url);
  }

  /** Available dogs only, by the filters that searches and counts share. */
  private filterParams(filters: DogFilters): URLSearchParams {
    const queryParams = new URLSearchParams({
      status: "available",
      availability_confidence: "high,medium",
      // Otherwise a dog with no recorded age matches every age bucket
      age_known: "true",
    });
    for (const [name, value] of Object.entries(filters)) {
      // Unset filters are dropped, and so is false: the API filters on true only
      if (value) queryParams.set(name, String(value));
    }
    return queryParams;
  }

  async searchDogs({
    sort,
    limit,
    offset,
    ...filters
  }: DogFilters & { sort?: string; limit?: number; offset?: number }, quick = false): Promise<Dog[]> {
    const queryParams = this.filterParams(filters);
    if (sort) queryParams.set("sort", sort);
    if (limit) queryParams.set("limit", limit.toString());
    if (offset) queryParams.set("offset", offset.toString());

    return this.get<Dog[]>(`/api/animals/?${queryParams.toString()}`, quick);
  }

  async getDogBySlug(slug: string): Promise<Dog> {
    const dog = await this.request<Dog>(`/api/animals/${encodeURIComponent(slug)}`);
    // A "slug" such as "statistics" is another endpoint, which answers 200
    if (typeof dog?.slug !== "string") {
      throw new Error(`Not found: no dog has the slug "${slug}"`);
    }
    return dog;
  }

  /** Listed breeds matching a name, part of one, a synonym or a typo; best first. */
  async suggestBreeds(query: string): Promise<BreedSuggestion[]> {
    const queryParams = new URLSearchParams({
      q: query,
      limit: MAX_BREED_SUGGESTIONS.toString(),
    });
    const { breeds } = await this.request<{ breeds: BreedSuggestion[] }>(
      `/api/search/suggest?${queryParams.toString()}`,
      SUGGEST_TIMEOUT,
      false
    );
    return breeds;
  }

  async getBreedStats(): Promise<BreedStats> {
    return this.request<BreedStats>("/api/animals/breeds/stats");
  }

  async getStatistics(): Promise<Statistics> {
    return this.request<Statistics>("/api/animals/statistics");
  }

  /** Dogs per country they are in; dogs whose country is unknown are left out. */
  async getLocationCounts(quick = false): Promise<LocationCount[]> {
    const { countries } = await this.get<{ countries: LocationCount[] }>(
      "/api/animals/stats/by-country",
      quick
    );
    return countries;
  }

  async getFilterCounts(filters: DogFilters = {}, quick = false): Promise<FilterCountsResponse> {
    return this.get<FilterCountsResponse>(
      `/api/animals/meta/filter_counts?${this.filterParams(filters).toString()}`,
      quick
    );
  }

  async getOrganizations({ active_only }: { active_only: boolean }): Promise<Organization[]> {
    // The API returns 20 unless told otherwise
    const queryParams = new URLSearchParams({
      active_only: active_only.toString(),
      limit: "1000",
    });

    return this.get<Organization[]>(`/api/organizations/?${queryParams.toString()}`);
  }
}

export const apiClient = new ApiClient();
