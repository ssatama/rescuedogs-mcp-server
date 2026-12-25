import { createRequire } from "node:module";
import axios, {
  AxiosInstance,
  AxiosError,
  AxiosRequestConfig,
} from "axios";
import { API_BASE_URL, MAX_BREED_SUGGESTIONS } from "../constants.js";

const require = createRequire(import.meta.url);
const { version } = require("../../package.json") as { version: string };
import type {
  Dog,
  Organization,
  BreedStats,
  BreedSuggestion,
  Statistics,
  FilterCountsResponse,
  ApiError,
} from "../types.js";

const REQUEST_TIMEOUT = 10000; // 10 seconds
const RETRY_DELAY_MS = 1000;
// One short try, for requests whose failure the caller can work around
const SUGGEST_TIMEOUT = 3000;
const QUICK_SEARCH_TIMEOUT = 6000;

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

  async searchDogs(params: {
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
    organization_id?: number;
    good_with_kids?: boolean;
    good_with_dogs?: boolean;
    good_with_cats?: boolean;
    sort?: string;
    limit?: number;
    offset?: number;
  }, quick = false): Promise<Dog[]> {
    // CRITICAL: Always filter for active, available dogs
    const queryParams = new URLSearchParams();
    queryParams.set("status", "available");
    queryParams.set("availability_confidence", "high,medium");
    // Otherwise a dog with no recorded age matches every age bucket
    queryParams.set("age_known", "true");

    if (params.search) queryParams.set("search", params.search);
    if (params.breed) queryParams.set("breed", params.breed);
    if (params.primary_breed) queryParams.set("primary_breed", params.primary_breed);
    if (params.breed_group) queryParams.set("breed_group", params.breed_group);
    if (params.standardized_size)
      queryParams.set("standardized_size", params.standardized_size);
    if (params.age_category) queryParams.set("age_category", params.age_category);
    if (params.sex) queryParams.set("sex", params.sex);
    if (params.energy_level) queryParams.set("energy_level", params.energy_level);
    if (params.energy) queryParams.set("energy", params.energy);
    if (params.home_type) queryParams.set("home_type", params.home_type);
    if (params.experience_level)
      queryParams.set("experience_level", params.experience_level);
    if (params.available_to_country)
      queryParams.set("available_to_country", params.available_to_country);
    if (params.organization_id)
      queryParams.set("organization_id", params.organization_id.toString());
    // The API filters on true only and ignores false, so false is not sent
    if (params.good_with_kids) queryParams.set("good_with_kids", "true");
    if (params.good_with_dogs) queryParams.set("good_with_dogs", "true");
    if (params.good_with_cats) queryParams.set("good_with_cats", "true");
    if (params.sort) queryParams.set("sort", params.sort);
    if (params.limit) queryParams.set("limit", params.limit.toString());
    if (params.offset) queryParams.set("offset", params.offset.toString());

    const url = `/api/animals/?${queryParams.toString()}`;
    return quick
      ? this.request<Dog[]>({ method: "GET", url, timeout: QUICK_SEARCH_TIMEOUT }, false)
      : this.request<Dog[]>({ method: "GET", url });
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

  async getFilterCounts(params?: {
    search?: string;
    breed?: string;
    primary_breed?: string;
    standardized_size?: string;
    age_category?: string;
    sex?: string;
    available_to_country?: string;
    good_with_kids?: boolean;
    good_with_dogs?: boolean;
    good_with_cats?: boolean;
  }): Promise<FilterCountsResponse> {
    const queryParams = new URLSearchParams();
    queryParams.set("status", "available");
    // Age counts must match what searchDogs returns for the same bucket
    queryParams.set("age_known", "true");

    if (params?.search) queryParams.set("search", params.search);
    if (params?.breed) queryParams.set("breed", params.breed);
    if (params?.primary_breed) queryParams.set("primary_breed", params.primary_breed);
    if (params?.standardized_size)
      queryParams.set("standardized_size", params.standardized_size);
    if (params?.age_category) queryParams.set("age_category", params.age_category);
    if (params?.sex) queryParams.set("sex", params.sex);
    if (params?.available_to_country)
      queryParams.set("available_to_country", params.available_to_country);
    if (params?.good_with_kids) queryParams.set("good_with_kids", "true");
    if (params?.good_with_dogs) queryParams.set("good_with_dogs", "true");
    if (params?.good_with_cats) queryParams.set("good_with_cats", "true");

    return this.request<FilterCountsResponse>({
      method: "GET",
      url: `/api/animals/meta/filter_counts?${queryParams.toString()}`,
    });
  }

  async getOrganizations(params?: {
    country?: string;
    active_only?: boolean;
    limit?: number;
    offset?: number;
  }): Promise<Organization[]> {
    const queryParams = new URLSearchParams();

    if (params?.country) queryParams.set("country", params.country);
    if (params?.active_only !== undefined)
      queryParams.set("active_only", params.active_only.toString());
    if (params?.limit) queryParams.set("limit", params.limit.toString());
    if (params?.offset) queryParams.set("offset", params.offset.toString());

    const url =
      queryParams.toString().length > 0
        ? `/api/organizations/?${queryParams.toString()}`
        : "/api/organizations/";

    return this.request<Organization[]>({
      method: "GET",
      url,
    });
  }

}

export const apiClient = new ApiClient();
