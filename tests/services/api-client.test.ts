import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { apiClient } from "../../src/services/api-client.js";

const mockFetch = vi.fn<typeof fetch>();
vi.stubGlobal("fetch", mockFetch);

/** The path and query of a request, without the API's address. */
const pathOf = (call = 0) => {
  const { pathname, search } = new URL(String(mockFetch.mock.calls[call]![0]));
  return pathname + search;
};
// A new Response each time: a body can be read once
const answer = (body: unknown, status = 200) => async () => Response.json(body, { status });
const failure = (status: number, detail?: unknown) => answer(detail ? { detail } : {}, status);
/** What fetch throws when it gets no answer. */
const networkError = (code: string) =>
  new TypeError("fetch failed", { cause: Object.assign(new Error(code), { code }) });
const timeoutError = () => new DOMException("The operation timed out", "TimeoutError");

describe("ApiClient", () => {
  beforeEach(() => {
    mockFetch.mockReset();
  });

  describe("searchDogs happy path", () => {
    it("calls correct URL with query params and returns data", async () => {
      const mockDogs = [{ id: 1, name: "Buddy" }];
      mockFetch.mockImplementation(answer(mockDogs));

      const result = await apiClient.searchDogs({
        primary_breed: "Golden Retriever",
        limit: 5,
      });

      expect(result).toEqual(mockDogs);
      expect(mockFetch).toHaveBeenCalledOnce();

      expect(pathOf()).toContain("/api/animals/");
      expect(pathOf()).toContain("status=available");
      expect(pathOf()).toContain("availability_confidence=high%2Cmedium");
      expect(pathOf()).toContain("primary_breed=Golden+Retriever");
      expect(pathOf()).toContain("limit=5");
    });

    it("always includes status and availability_confidence filters", async () => {
      mockFetch.mockImplementation(answer([]));

      await apiClient.searchDogs({});

      expect(pathOf()).toContain("status=available");
      expect(pathOf()).toContain("availability_confidence=high%2Cmedium");
    });

    // Without age_known the API also matches dogs with no recorded age in
    // every age bucket, so a "puppy" search returned adults of unknown age.
    it("always asks for dogs whose age is known to match an age bucket", async () => {
      mockFetch.mockImplementation(answer([]));

      await apiClient.searchDogs({ age_category: "Puppy" });

      expect(pathOf()).toContain("age_known=true");
    });

    it("passes the energy band and sort order", async () => {
      mockFetch.mockImplementation(answer([]));

      await apiClient.searchDogs({ energy: "high", sort: "oldest" });

      expect(pathOf()).toContain("energy=high");
      expect(pathOf()).toContain("sort=oldest");
    });

    it("sends compatibility filters only when true", async () => {
      mockFetch.mockImplementation(answer([]));

      await apiClient.searchDogs({
        good_with_kids: true,
        good_with_dogs: false,
        good_with_cats: false,
      });

      expect(pathOf()).toContain("good_with_kids=true");
      expect(pathOf()).not.toContain("good_with_dogs");
      expect(pathOf()).not.toContain("good_with_cats");
    });
  });

  describe("getDogBySlug", () => {
    it("calls correct URL with slug", async () => {
      const mockDog = { id: 1, slug: "buddy-golden", name: "Buddy" };
      mockFetch.mockImplementation(answer(mockDog));

      const result = await apiClient.getDogBySlug("buddy-golden");

      expect(result).toEqual(mockDog);
      expect(pathOf()).toBe("/api/animals/buddy-golden");
    });

    // /api/animals/statistics and friends answer 200 with something else
    it("treats an answer that is not a dog as not found", async () => {
      mockFetch.mockImplementation(answer({ total_dogs: 1500 }));
      await expect(apiClient.getDogBySlug("statistics")).rejects.toThrow("Not found:");
    });
  });

  describe("suggestBreeds", () => {
    it("returns the breeds of the API's search suggestions", async () => {
      const breeds = [{ name: "Podenco", slug: "podenco", count: 45, matched_synonym: null }];
      mockFetch.mockImplementation(answer({ breeds, rescues: [], dogs: [], filters: [] }));

      await expect(apiClient.suggestBreeds("podenco")).resolves.toEqual(breeds);
      expect(pathOf()).toBe("/api/search/suggest?q=podenco&limit=10");
    });

    // A search waits for this, and works without it
    it("gives up quickly, without a retry", async () => {
      const timeout = vi.spyOn(AbortSignal, "timeout");
      mockFetch.mockImplementation(failure(503, "down"));

      await expect(apiClient.suggestBreeds("podenco")).rejects.toThrow("Server error");
      expect(mockFetch).toHaveBeenCalledOnce();
      expect(timeout).toHaveBeenCalledWith(3000);
    });
  });

  it("searchDogs can give up quickly, without a retry", async () => {
    const timeout = vi.spyOn(AbortSignal, "timeout");
    mockFetch.mockImplementation(failure(503, "down"));

    await expect(apiClient.searchDogs({}, true)).rejects.toThrow("Server error");
    expect(mockFetch).toHaveBeenCalledOnce();
    expect(timeout).toHaveBeenCalledWith(6000);
  });

  describe("getBreedStats", () => {
    it("calls correct URL", async () => {
      const mockStats = { total_dogs: 1500 };
      mockFetch.mockImplementation(answer(mockStats));

      const result = await apiClient.getBreedStats();

      expect(result).toEqual(mockStats);
      expect(pathOf()).toBe("/api/animals/breeds/stats");
    });
  });

  describe("getStatistics", () => {
    it("calls correct URL", async () => {
      const mockStats = { total_dogs: 2500 };
      mockFetch.mockImplementation(answer(mockStats));

      const result = await apiClient.getStatistics();

      expect(result).toEqual(mockStats);
      expect(pathOf()).toBe("/api/animals/statistics");
    });
  });

  describe("getFilterCounts", () => {
    it("calls correct URL with filters", async () => {
      const mockCounts = { size_options: [] };
      mockFetch.mockImplementation(answer(mockCounts));

      const result = await apiClient.getFilterCounts({
        primary_breed: "Golden Retriever",
        sex: "Male",
      });

      expect(result).toEqual(mockCounts);
      expect(pathOf()).toContain("/api/animals/meta/filter_counts?");
      expect(pathOf()).toContain("status=available");
      expect(pathOf()).toContain("primary_breed=Golden+Retriever");
      expect(pathOf()).toContain("sex=Male");
    });

    it("always includes status=available filter", async () => {
      mockFetch.mockImplementation(answer({}));

      await apiClient.getFilterCounts();

      expect(pathOf()).toContain("status=available");
    });

    it("counts age buckets over dogs whose age is known, as search does", async () => {
      mockFetch.mockImplementation(answer({}));

      await apiClient.getFilterCounts();

      expect(pathOf()).toContain("age_known=true");
    });

    it("passes compatibility filters", async () => {
      mockFetch.mockImplementation(answer({}));

      await apiClient.getFilterCounts({ good_with_kids: true, good_with_cats: true });

      expect(pathOf()).toContain("good_with_kids=true");
      expect(pathOf()).toContain("good_with_cats=true");
      expect(pathOf()).not.toContain("good_with_dogs");
    });
  });

  describe("getOrganizations", () => {
    it("asks for every organization, not the API's default of 20", async () => {
      mockFetch.mockImplementation(answer([]));

      await apiClient.getOrganizations({ active_only: true });

      expect(pathOf()).toBe("/api/organizations/?active_only=true&limit=1000");
    });
  });

  it("sends the same filters for a search and its counts", async () => {
    mockFetch.mockImplementation(answer([]));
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

    const [search, counts] = [0, 1].map((call) => pathOf(call).split("?")[1]);
    expect(counts).toBe(search);
    expect(search).toContain("location_country=UK");
    expect(search).toContain("good_with_cats=true");
    expect(search).not.toContain("good_with_dogs");
  });

  it("identifies itself and asks for JSON", async () => {
    mockFetch.mockImplementation(answer([]));
    await apiClient.searchDogs({});

    expect(mockFetch.mock.calls[0]![1]?.headers).toMatchObject({
      Accept: "application/json",
      "User-Agent": expect.stringMatching(/^rescuedogs-mcp-server\/\d/),
    });
  });

  // fetch refuses such a URL, with an error that quotes the password
  it("sends credentials in RESCUEDOGS_API_URL as a header", async () => {
    vi.stubEnv("RESCUEDOGS_API_URL", "https://user:s%40cret@staging.example.com/");
    vi.resetModules();
    try {
      const { apiClient } = await import("../../src/services/api-client.js");
      mockFetch.mockImplementation(answer([]));
      await apiClient.searchDogs({});
    } finally {
      vi.unstubAllEnvs();
      vi.resetModules();
    }

    const [url, options] = mockFetch.mock.calls[0]!;
    expect(String(url)).toMatch(/^https:\/\/staging\.example\.com\/api\/animals\//);
    expect(options?.headers).toMatchObject({
      Authorization: `Basic ${Buffer.from("user:s@cret").toString("base64")}`,
    });
  });

  describe("error handling", () => {
    it("throws 'Not found' for 404 response", async () => {
      const error = failure(404, "Dog not found");
      mockFetch.mockImplementation(error);

      await expect(apiClient.searchDogs({})).rejects.toThrow("Not found:");
    });

    it("throws 'Invalid request' for 422 response", async () => {
      const error = failure(422, "Validation error");
      mockFetch.mockImplementation(error);

      await expect(apiClient.searchDogs({})).rejects.toThrow("Invalid request:");
    });

    // FastAPI lists the issues of a 422; it used to read "[object Object]"
    it("names the parameter a 422 rejects", async () => {
      const error = failure(422, [
        { loc: ["query", "standardized_size"], msg: "Input should be 'Small'" },
      ]);
      mockFetch.mockImplementation(error);

      await expect(apiClient.searchDogs({})).rejects.toThrow(
        "Invalid request: standardized_size: Input should be 'Small'"
      );
    });

    it("throws 'Rate limited' for 429 response", async () => {
      vi.useFakeTimers();
      const error = failure(429);
      mockFetch.mockImplementation(error);

      const promise = apiClient.searchDogs({});
      promise.catch(() => {});
      await vi.runAllTimersAsync();
      await expect(promise).rejects.toThrow("Rate limited:");
      vi.useRealTimers();
    });

    it("throws 'Server error' for 500 response", async () => {
      vi.useFakeTimers();
      const error = failure(500);
      mockFetch.mockImplementation(error);

      const promise = apiClient.searchDogs({});
      promise.catch(() => {});
      await vi.runAllTimersAsync();
      await expect(promise).rejects.toThrow("Server error:");
      vi.useRealTimers();
    });

    it("throws 'Request timeout' when time runs out", async () => {
      vi.useFakeTimers();
      const error = timeoutError();
      mockFetch.mockRejectedValue(error);

      const promise = apiClient.searchDogs({});
      promise.catch(() => {});
      await vi.runAllTimersAsync();
      await expect(promise).rejects.toThrow("Request timeout:");
      vi.useRealTimers();
    });

    it("throws 'Connection error' for ECONNREFUSED", async () => {
      vi.useFakeTimers();
      const error = networkError("ECONNREFUSED");
      mockFetch.mockRejectedValue(error);

      const promise = apiClient.searchDogs({});
      promise.catch(() => {});
      await vi.runAllTimersAsync();
      await expect(promise).rejects.toThrow("Connection error:");
      vi.useRealTimers();
    });

    it("names the cause of any other network failure", async () => {
      mockFetch.mockRejectedValue(networkError("ECONNRESET"));

      await expect(apiClient.searchDogs({})).rejects.toThrow("Network error: ECONNRESET");
      expect(mockFetch).toHaveBeenCalledOnce();
    });

    it("reports an error answer that isn't JSON by its status", async () => {
      mockFetch.mockImplementation(async () => new Response("<html>", { status: 403 }));

      await expect(apiClient.searchDogs({})).rejects.toThrow("API error (403)");
    });

    it("passes through other errors", async () => {
      mockFetch.mockRejectedValue(new Error("Something unexpected"));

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
      const error500 = failure(500);
      mockFetch
        .mockImplementationOnce(error500)
        .mockImplementationOnce(answer([{ id: 1 }]));

      const promise = apiClient.searchDogs({});
      await vi.runAllTimersAsync();
      const result = await promise;

      expect(result).toEqual([{ id: 1 }]);
      expect(mockFetch).toHaveBeenCalledTimes(2);
    });

    it("retries on 429 and succeeds on second try", async () => {
      const error429 = failure(429);
      mockFetch
        .mockImplementationOnce(error429)
        .mockImplementationOnce(answer([{ id: 2 }]));

      const promise = apiClient.searchDogs({});
      await vi.runAllTimersAsync();
      const result = await promise;

      expect(result).toEqual([{ id: 2 }]);
      expect(mockFetch).toHaveBeenCalledTimes(2);
    });

    it("retries on a timeout and succeeds on second try", async () => {
      const errorTimeout = timeoutError();
      mockFetch
        .mockRejectedValueOnce(errorTimeout)
        .mockImplementationOnce(answer([{ id: 3 }]));

      const promise = apiClient.searchDogs({});
      await vi.runAllTimersAsync();
      const result = await promise;

      expect(result).toEqual([{ id: 3 }]);
      expect(mockFetch).toHaveBeenCalledTimes(2);
    });

    it("retries on ECONNREFUSED and succeeds on second try", async () => {
      const errorRefused = networkError("ECONNREFUSED");
      mockFetch
        .mockRejectedValueOnce(errorRefused)
        .mockImplementationOnce(answer([{ id: 4 }]));

      const promise = apiClient.searchDogs({});
      await vi.runAllTimersAsync();
      const result = await promise;

      expect(result).toEqual([{ id: 4 }]);
      expect(mockFetch).toHaveBeenCalledTimes(2);
    });

    it("does NOT retry on 404", async () => {
      const error404 = failure(404, "Not found");
      mockFetch.mockImplementationOnce(error404);

      await expect(apiClient.searchDogs({})).rejects.toThrow("Not found:");
      expect(mockFetch).toHaveBeenCalledTimes(1);
    });

    it("does NOT retry on 422", async () => {
      const error422 = failure(422, "Validation error");
      mockFetch.mockImplementationOnce(error422);

      await expect(apiClient.searchDogs({})).rejects.toThrow("Invalid request:");
      expect(mockFetch).toHaveBeenCalledTimes(1);
    });

    it("throws after both attempts fail (two 500s)", async () => {
      const error500a = failure(500);
      const error500b = failure(500);
      mockFetch
        .mockImplementationOnce(error500a)
        .mockImplementationOnce(error500b);

      const promise = apiClient.searchDogs({});
      promise.catch(() => {}); // Prevent unhandled rejection during timer advancement
      await vi.runAllTimersAsync();

      await expect(promise).rejects.toThrow("Server error:");
      expect(mockFetch).toHaveBeenCalledTimes(2);
    });

    it("does NOT retry other errors", async () => {
      mockFetch.mockRejectedValueOnce(new Error("Something unexpected"));

      await expect(apiClient.searchDogs({})).rejects.toThrow(
        "Something unexpected"
      );
      expect(mockFetch).toHaveBeenCalledTimes(1);
    });
  });
});
