import { createRequire } from "node:module";
import axios, {
  AxiosInstance,
  AxiosError,
  AxiosRequestConfig,
} from "axios";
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

class ApiClient {
  private client: AxiosInstance;

  constructor() {
    this.client = axios.create({
      baseURL: API_BASE_URL,
      timeout: REQUEST_TIMEOUT,
      headers: {
        "Content-Type": "application/json",
        "Accept": "application/json",
        "User-Agent": `rescuedogs-mcp-server/${version}`,
      },
    });
  }

  private isRetryableError(error: unknown): boolean {
    if (!axios.isAxiosError(error)) return false;
    const axiosError = error as AxiosError;
    if (axiosError.response) {
      const status = axiosError.response.status;
      return status === 429 || status >= 500;
    }
    const code = axiosError.code;
    return code === "ECONNABORTED" || code === "ENOTFOUND" || code === "ECONNREFUSED";
  }

  private async request<T>(config: AxiosRequestConfig, retry = true): Promise<T> {
    try {
      const response = await this.client.request<T>(config);
      return response.data;
    } catch (error) {
      if (retry && this.isRetryableError(error)) {
        await new Promise((resolve) => setTimeout(resolve, RETRY_DELAY_MS));
        try {
          const response = await this.client.request<T>(config);
          return response.data;
        } catch (retryError) {
          throw this.handleError(retryError);
        }
      }
      throw this.handleError(error);
    }
  }

  private handleError(error: unknown): Error {
    if (axios.isAxiosError(error)) {
      const axiosError = error as AxiosError<ApiError>;

      if (axiosError.response) {
        const { status, data } = axiosError.response;

        if (status === 404) {
          return new Error(
            `Not found: ${detailText(data?.detail) || "The requested resource was not found"}`
          );
        }

        if (status === 422) {
          return new Error(
            `Invalid request: ${detailText(data?.detail) || "Validation error"}`
          );
        }

        if (status === 429) {
          return new Error(
            "Rate limited: Too many requests. Please try again in a moment."
          );
        }

        if (status >= 500) {
          return new Error(
            "Server error: The rescue dogs API is temporarily unavailable. Please try again later."
          );
        }

        return new Error(
          detailText(data?.detail) || `API error (${status}): ${axiosError.message}`
        );
      }

      if (axiosError.code === "ECONNABORTED") {
        return new Error(
          "Request timeout: The API took too long to respond. Please try again."
        );
      }

      if (axiosError.code === "ENOTFOUND" || axiosError.code === "ECONNREFUSED") {
        return new Error(
          "Connection error: Unable to reach the rescue dogs API. Please check your internet connection."
        );
      }

      return new Error(`Network error: ${axiosError.message}`);
    }

    if (error instanceof Error) {
      return error;
    }

    return new Error("An unexpected error occurred");
  }

  /** `quick` is one short try, for requests whose failure the caller can work around. */
  private get<T>(url: string, quick: boolean): Promise<T> {
    return quick
      ? this.request<T>({ method: "GET", url, timeout: QUICK_TIMEOUT }, false)
      : this.request<T>({ method: "GET", url });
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
    const dog = await this.request<Dog>({
      method: "GET",
      url: `/api/animals/${encodeURIComponent(slug)}`,
    });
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
      {
        method: "GET",
        url: `/api/search/suggest?${queryParams.toString()}`,
        timeout: SUGGEST_TIMEOUT,
      },
      false
    );
    return breeds;
  }

  async getBreedStats(): Promise<BreedStats> {
    return this.request<BreedStats>({
      method: "GET",
      url: "/api/animals/breeds/stats",
    });
  }

  async getStatistics(): Promise<Statistics> {
    return this.request<Statistics>({
      method: "GET",
      url: "/api/animals/statistics",
    });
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

  async getOrganizations(
    { active_only }: { active_only: boolean },
    quick = false
  ): Promise<Organization[]> {
    // The API returns 20 unless told otherwise
    const queryParams = new URLSearchParams({
      active_only: active_only.toString(),
      limit: "1000",
    });

    return this.get<Organization[]>(`/api/organizations/?${queryParams.toString()}`, quick);
  }
}

export const apiClient = new ApiClient();
