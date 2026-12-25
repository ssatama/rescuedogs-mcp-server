import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import axios from "axios";

// Use vi.hoisted so the mock fn is available when vi.mock factory runs (hoisted)
const { mockRequest } = vi.hoisted(() => ({
  mockRequest: vi.fn(),
}));

vi.mock("axios", async () => {
  const actual = await vi.importActual<typeof import("axios")>("axios");
  return {
    ...actual,
    default: {
      ...actual.default,
      create: vi.fn(() => ({
        request: mockRequest,
      })),
    },
  };
});

// Import after mock setup — triggers constructor which calls axios.create
import { apiClient } from "../../src/services/api-client.js";

describe("ApiClient", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe("searchDogs happy path", () => {
    it("calls correct URL with query params and returns data", async () => {
      const mockDogs = [{ id: 1, name: "Buddy" }];
      mockRequest.mockResolvedValue({ data: mockDogs });

      const result = await apiClient.searchDogs({
        primary_breed: "Golden Retriever",
        limit: 5,
      });

      expect(result).toEqual(mockDogs);
      expect(mockRequest).toHaveBeenCalledOnce();

      const config = mockRequest.mock.calls[0]![0];
      expect(config.method).toBe("GET");
      expect(config.url).toContain("/api/animals/");
      expect(config.url).toContain("status=available");
      expect(config.url).toContain("availability_confidence=high%2Cmedium");
      expect(config.url).toContain("primary_breed=Golden+Retriever");
      expect(config.url).toContain("limit=5");
    });

    it("always includes status and availability_confidence filters", async () => {
      mockRequest.mockResolvedValue({ data: [] });

      await apiClient.searchDogs({});

      const config = mockRequest.mock.calls[0]![0];
      expect(config.url).toContain("status=available");
      expect(config.url).toContain("availability_confidence=high%2Cmedium");
    });

    // Without age_known the API also matches dogs with no recorded age in
    // every age bucket, so a "puppy" search returned adults of unknown age.
    it("always asks for dogs whose age is known to match an age bucket", async () => {
      mockRequest.mockResolvedValue({ data: [] });

      await apiClient.searchDogs({ age_category: "Puppy" });

      const config = mockRequest.mock.calls[0]![0];
      expect(config.url).toContain("age_known=true");
    });

    it("passes the energy band and sort order", async () => {
      mockRequest.mockResolvedValue({ data: [] });

      await apiClient.searchDogs({ energy: "high", sort: "oldest" });

      const config = mockRequest.mock.calls[0]![0];
      expect(config.url).toContain("energy=high");
      expect(config.url).toContain("sort=oldest");
    });

    it("sends compatibility filters only when true", async () => {
      mockRequest.mockResolvedValue({ data: [] });

      await apiClient.searchDogs({
        good_with_kids: true,
        good_with_dogs: false,
        good_with_cats: false,
      });

      const config = mockRequest.mock.calls[0]![0];
      expect(config.url).toContain("good_with_kids=true");
      expect(config.url).not.toContain("good_with_dogs");
      expect(config.url).not.toContain("good_with_cats");
    });
  });

  describe("getDogBySlug", () => {
    it("calls correct URL with slug", async () => {
      const mockDog = { id: 1, slug: "buddy-golden", name: "Buddy" };
      mockRequest.mockResolvedValue({ data: mockDog });

      const result = await apiClient.getDogBySlug("buddy-golden");

      expect(result).toEqual(mockDog);
      const config = mockRequest.mock.calls[0]![0];
      expect(config.url).toBe("/api/animals/buddy-golden");
    });

    // /api/animals/statistics and friends answer 200 with something else
    it("treats an answer that is not a dog as not found", async () => {
      mockRequest.mockResolvedValue({ data: { total_dogs: 1500 } });
      await expect(apiClient.getDogBySlug("statistics")).rejects.toThrow("Not found:");
    });
  });

  describe("suggestBreeds", () => {
    it("returns the breeds of the API's search suggestions", async () => {
      const breeds = [{ name: "Podenco", slug: "podenco", count: 45, matched_synonym: null }];
      mockRequest.mockResolvedValue({ data: { breeds, rescues: [], dogs: [], filters: [] } });

      await expect(apiClient.suggestBreeds("podenco")).resolves.toEqual(breeds);
      const config = mockRequest.mock.calls[0]![0];
      expect(config.url).toBe("/api/search/suggest?q=podenco&limit=10");
    });

    // A search waits for this, and works without it
    it("gives up quickly, without a retry", async () => {
      mockRequest.mockRejectedValue(createAxiosError(503, { detail: "down" }));

      await expect(apiClient.suggestBreeds("podenco")).rejects.toThrow("Server error");
      expect(mockRequest).toHaveBeenCalledOnce();
      expect(mockRequest.mock.calls[0]![0].timeout).toBeLessThanOrEqual(3000);
    });
  });

  it("searchDogs can give up quickly, without a retry", async () => {
    mockRequest.mockRejectedValue(createAxiosError(503, { detail: "down" }));

    await expect(apiClient.searchDogs({}, true)).rejects.toThrow("Server error");
    expect(mockRequest).toHaveBeenCalledOnce();
    expect(mockRequest.mock.calls[0]![0].timeout).toBeLessThan(10000);
  });

  describe("getBreedStats", () => {
    it("calls correct URL", async () => {
      const mockStats = { total_dogs: 1500 };
      mockRequest.mockResolvedValue({ data: mockStats });

      const result = await apiClient.getBreedStats();

      expect(result).toEqual(mockStats);
      const config = mockRequest.mock.calls[0]![0];
      expect(config.url).toBe("/api/animals/breeds/stats");
    });
  });

  describe("getStatistics", () => {
    it("calls correct URL", async () => {
      const mockStats = { total_dogs: 2500 };
      mockRequest.mockResolvedValue({ data: mockStats });

      const result = await apiClient.getStatistics();

      expect(result).toEqual(mockStats);
      const config = mockRequest.mock.calls[0]![0];
      expect(config.url).toBe("/api/animals/statistics");
    });
  });

  describe("getFilterCounts", () => {
    it("calls correct URL with filters", async () => {
      const mockCounts = { size_options: [] };
      mockRequest.mockResolvedValue({ data: mockCounts });

      const result = await apiClient.getFilterCounts({
        primary_breed: "Golden Retriever",
        sex: "Male",
      });

      expect(result).toEqual(mockCounts);
      const config = mockRequest.mock.calls[0]![0];
      expect(config.url).toContain("/api/animals/meta/filter_counts?");
      expect(config.url).toContain("status=available");
      expect(config.url).toContain("primary_breed=Golden+Retriever");
      expect(config.url).toContain("sex=Male");
    });

    it("always includes status=available filter", async () => {
      mockRequest.mockResolvedValue({ data: {} });

      await apiClient.getFilterCounts();

      const config = mockRequest.mock.calls[0]![0];
      expect(config.url).toContain("status=available");
    });

    it("counts age buckets over dogs whose age is known, as search does", async () => {
      mockRequest.mockResolvedValue({ data: {} });

      await apiClient.getFilterCounts();

      const config = mockRequest.mock.calls[0]![0];
      expect(config.url).toContain("age_known=true");
    });

    it("passes compatibility filters", async () => {
      mockRequest.mockResolvedValue({ data: {} });

      await apiClient.getFilterCounts({ good_with_kids: true, good_with_cats: true });

      const config = mockRequest.mock.calls[0]![0];
      expect(config.url).toContain("good_with_kids=true");
      expect(config.url).toContain("good_with_cats=true");
      expect(config.url).not.toContain("good_with_dogs");
    });
  });

  describe("getOrganizations", () => {
    it("asks for every organization, not the API's default of 20", async () => {
      mockRequest.mockResolvedValue({ data: [] });

      await apiClient.getOrganizations({ active_only: true });

      const config = mockRequest.mock.calls[0]![0];
      expect(config.url).toBe("/api/organizations/?active_only=true&limit=1000");
    });
  });

  it("sends the same filters for a search and its counts", async () => {
    mockRequest.mockResolvedValue({ data: [] });
    const filters = {
      primary_breed: "Hound",
      location_country: "UK",
      organization_id: 28,
      good_with_cats: true,
      good_with_dogs: false,
      energy: "high",
    };

    await apiClient.searchDogs(filters);
    await apiClient.getFilterCounts(filters);

    const [search, counts] = mockRequest.mock.calls.map(([config]) => config.url.split("?")[1]);
    expect(counts).toBe(search);
    expect(search).toContain("location_country=UK");
    expect(search).toContain("good_with_cats=true");
    expect(search).not.toContain("good_with_dogs");
  });

  describe("error handling", () => {
    it("throws 'Not found' for 404 response", async () => {
      const error = createAxiosError(404, { detail: "Dog not found" });
      mockRequest.mockRejectedValue(error);

      await expect(apiClient.searchDogs({})).rejects.toThrow("Not found:");
    });

    it("throws 'Invalid request' for 422 response", async () => {
      const error = createAxiosError(422, { detail: "Validation error" });
      mockRequest.mockRejectedValue(error);

      await expect(apiClient.searchDogs({})).rejects.toThrow("Invalid request:");
    });

    // FastAPI lists the issues of a 422; it used to read "[object Object]"
    it("names the parameter a 422 rejects", async () => {
      const error = createAxiosError(422, {
        detail: [{ loc: ["query", "standardized_size"], msg: "Input should be 'Small'" }],
      });
      mockRequest.mockRejectedValue(error);

      await expect(apiClient.searchDogs({})).rejects.toThrow(
        "Invalid request: standardized_size: Input should be 'Small'"
      );
    });

    it("throws 'Rate limited' for 429 response", async () => {
      vi.useFakeTimers();
      const error = createAxiosError(429);
      mockRequest.mockRejectedValue(error);

      const promise = apiClient.searchDogs({});
      promise.catch(() => {});
      await vi.runAllTimersAsync();
      await expect(promise).rejects.toThrow("Rate limited:");
      vi.useRealTimers();
    });

    it("throws 'Server error' for 500 response", async () => {
      vi.useFakeTimers();
      const error = createAxiosError(500);
      mockRequest.mockRejectedValue(error);

      const promise = apiClient.searchDogs({});
      promise.catch(() => {});
      await vi.runAllTimersAsync();
      await expect(promise).rejects.toThrow("Server error:");
      vi.useRealTimers();
    });

    it("throws 'Request timeout' for ECONNABORTED", async () => {
      vi.useFakeTimers();
      const error = createAxiosNetworkError("ECONNABORTED");
      mockRequest.mockRejectedValue(error);

      const promise = apiClient.searchDogs({});
      promise.catch(() => {});
      await vi.runAllTimersAsync();
      await expect(promise).rejects.toThrow("Request timeout:");
      vi.useRealTimers();
    });

    it("throws 'Connection error' for ECONNREFUSED", async () => {
      vi.useFakeTimers();
      const error = createAxiosNetworkError("ECONNREFUSED");
      mockRequest.mockRejectedValue(error);

      const promise = apiClient.searchDogs({});
      promise.catch(() => {});
      await vi.runAllTimersAsync();
      await expect(promise).rejects.toThrow("Connection error:");
      vi.useRealTimers();
    });

    it("passes through non-axios errors", async () => {
      mockRequest.mockRejectedValue(new Error("Something unexpected"));

      await expect(apiClient.searchDogs({})).rejects.toThrow(
        "Something unexpected"
      );
    });
  });

  describe("retry logic", () => {
    beforeEach(() => {
      vi.useFakeTimers();
    });

    afterEach(() => {
      vi.useRealTimers();
    });

    it("retries on 500 and succeeds on second try", async () => {
      const error500 = createAxiosError(500);
      mockRequest
        .mockRejectedValueOnce(error500)
        .mockResolvedValueOnce({ data: [{ id: 1 }] });

      const promise = apiClient.searchDogs({});
      await vi.runAllTimersAsync();
      const result = await promise;

      expect(result).toEqual([{ id: 1 }]);
      expect(mockRequest).toHaveBeenCalledTimes(2);
    });

    it("retries on 429 and succeeds on second try", async () => {
      const error429 = createAxiosError(429);
      mockRequest
        .mockRejectedValueOnce(error429)
        .mockResolvedValueOnce({ data: [{ id: 2 }] });

      const promise = apiClient.searchDogs({});
      await vi.runAllTimersAsync();
      const result = await promise;

      expect(result).toEqual([{ id: 2 }]);
      expect(mockRequest).toHaveBeenCalledTimes(2);
    });

    it("retries on ECONNABORTED and succeeds on second try", async () => {
      const errorTimeout = createAxiosNetworkError("ECONNABORTED");
      mockRequest
        .mockRejectedValueOnce(errorTimeout)
        .mockResolvedValueOnce({ data: [{ id: 3 }] });

      const promise = apiClient.searchDogs({});
      await vi.runAllTimersAsync();
      const result = await promise;

      expect(result).toEqual([{ id: 3 }]);
      expect(mockRequest).toHaveBeenCalledTimes(2);
    });

    it("retries on ECONNREFUSED and succeeds on second try", async () => {
      const errorRefused = createAxiosNetworkError("ECONNREFUSED");
      mockRequest
        .mockRejectedValueOnce(errorRefused)
        .mockResolvedValueOnce({ data: [{ id: 4 }] });

      const promise = apiClient.searchDogs({});
      await vi.runAllTimersAsync();
      const result = await promise;

      expect(result).toEqual([{ id: 4 }]);
      expect(mockRequest).toHaveBeenCalledTimes(2);
    });

    it("does NOT retry on 404", async () => {
      const error404 = createAxiosError(404, { detail: "Not found" });
      mockRequest.mockRejectedValueOnce(error404);

      await expect(apiClient.searchDogs({})).rejects.toThrow("Not found:");
      expect(mockRequest).toHaveBeenCalledTimes(1);
    });

    it("does NOT retry on 422", async () => {
      const error422 = createAxiosError(422, { detail: "Validation error" });
      mockRequest.mockRejectedValueOnce(error422);

      await expect(apiClient.searchDogs({})).rejects.toThrow("Invalid request:");
      expect(mockRequest).toHaveBeenCalledTimes(1);
    });

    it("throws after both attempts fail (two 500s)", async () => {
      const error500a = createAxiosError(500);
      const error500b = createAxiosError(500);
      mockRequest
        .mockRejectedValueOnce(error500a)
        .mockRejectedValueOnce(error500b);

      const promise = apiClient.searchDogs({});
      promise.catch(() => {}); // Prevent unhandled rejection during timer advancement
      await vi.runAllTimersAsync();

      await expect(promise).rejects.toThrow("Server error:");
      expect(mockRequest).toHaveBeenCalledTimes(2);
    });

    it("does NOT retry non-axios errors", async () => {
      mockRequest.mockRejectedValueOnce(new Error("Something unexpected"));

      await expect(apiClient.searchDogs({})).rejects.toThrow(
        "Something unexpected"
      );
      expect(mockRequest).toHaveBeenCalledTimes(1);
    });
  });
});

// Helper to create axios-like errors
type AxiosErrorType = import("axios").AxiosError<{ detail?: unknown }>;

function createAxiosError(
  status: number,
  data?: { detail: unknown }
): AxiosErrorType {
  const error = new axios.AxiosError(
    `Request failed with status ${status}`,
    undefined,
    {} as any,
    {},
    {
      status,
      data: data || {},
      statusText: "",
      headers: {} as any,
      config: {} as any,
    }
  ) as AxiosErrorType;
  return error;
}

function createAxiosNetworkError(code: string): AxiosErrorType {
  const error = new axios.AxiosError(
    "Network Error",
    code,
    {} as any,
    {}
  ) as AxiosErrorType;
  return error;
}
