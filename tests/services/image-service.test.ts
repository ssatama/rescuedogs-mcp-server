import { describe, it, expect, vi, beforeEach } from "vitest";
import { buildVariantUrl } from "../../src/services/image-service.js";

vi.mock("../../src/services/cache-service.js", () => ({
  cacheService: {
    getImage: vi.fn(),
    setImage: vi.fn(),
  },
}));

// Import after mocks are set up
import { cacheService } from "../../src/services/cache-service.js";
import { fetchDogImage, fetchDogImages } from "../../src/services/image-service.js";

const mockFetch = vi.fn<typeof fetch>();
vi.stubGlobal("fetch", mockFetch);

const photo = (body: Buffer, type?: string) =>
  new Response(body, { headers: type ? { "content-type": type } : {} });
const mockedCache = vi.mocked(cacheService);

// Pre-generated WebP variants: Cloudflare bills every /cdn-cgi/image/ transformation
describe("buildVariantUrl", () => {
  it("points a thumbnail at the 320px variant", () => {
    expect(buildVariantUrl("https://images.rescuedogs.me/dogs/buddy.jpg", "thumbnail")).toBe(
      "https://images.rescuedogs.me/dogs/buddy_w320.webp"
    );
  });

  it("points a medium image at the 640px variant", () => {
    expect(buildVariantUrl("https://images.rescuedogs.me/dogs/buddy.jpg", "medium")).toBe(
      "https://images.rescuedogs.me/dogs/buddy_w640.webp"
    );
  });

  it("only replaces the file extension, not dots in folder names", () => {
    expect(
      buildVariantUrl("https://images.rescuedogs.me/rescue_dogs/tierschutzverein_europa_e.v./rex_1.jpg", "thumbnail")
    ).toBe("https://images.rescuedogs.me/rescue_dogs/tierschutzverein_europa_e.v./rex_1_w320.webp");
  });

  it("unwraps an old transformation URL", () => {
    expect(
      buildVariantUrl("https://images.rescuedogs.me/cdn-cgi/image/w=200,f=jpeg/dogs/buddy.jpg", "thumbnail")
    ).toBe("https://images.rescuedogs.me/dogs/buddy_w320.webp");
  });

  it.each([
    "https://external-site.com/images/dog.jpg",
    "https://images.rescuedogs.me.evil.example/dog.jpg",
    "https://evil.example/images.rescuedogs.me/dog.jpg",
    "http://images.rescuedogs.me/dog.jpg",
    "https://images.rescuedogs.me:8443/dog.jpg",
    "http://browserless.railway.internal:3000/json",
  ])("returns null for %s, which is not our image host", (url) => {
    expect(buildVariantUrl(url, "thumbnail")).toBeNull();
  });

  it("returns null for empty string", () => {
    expect(buildVariantUrl("", "thumbnail")).toBeNull();
  });

  it("returns null for invalid URL format", () => {
    expect(buildVariantUrl("not-a-url", "thumbnail")).toBeNull();
  });
});

it("loads with a RESCUEDOGS_IMAGE_URL that is not a URL", async () => {
  vi.stubEnv("RESCUEDOGS_IMAGE_URL", "images.rescuedogs.me");
  vi.resetModules();
  try {
    await expect(import("../../src/services/image-service.js")).resolves.toBeDefined();
  } finally {
    vi.unstubAllEnvs();
    vi.resetModules();
  }
});

describe("fetchDogImage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockFetch.mockReset();
  });

  it("returns null for null imageUrl", async () => {
    const result = await fetchDogImage(null);
    expect(result).toBeNull();
    expect(mockFetch).not.toHaveBeenCalled();
  });

  it("returns null for undefined imageUrl", async () => {
    const result = await fetchDogImage(undefined);
    expect(result).toBeNull();
  });

  it("returns cached data without a request", async () => {
    mockedCache.getImage.mockReturnValue(JSON.stringify({ data: "cached-base64", mimeType: "image/webp" }));

    const result = await fetchDogImage("https://images.rescuedogs.me/dogs/buddy.jpg");

    expect(result).toEqual({
      type: "image",
      data: "cached-base64",
      mimeType: "image/webp",
    });
    expect(mockFetch).not.toHaveBeenCalled();
  });

  it("fetches image and returns base64 content", async () => {
    mockedCache.getImage.mockReturnValue(undefined);
    const fakeBuffer = Buffer.from("fake-image-data");
    mockFetch.mockResolvedValue(photo(fakeBuffer, "image/webp"));

    const result = await fetchDogImage("https://images.rescuedogs.me/dogs/buddy.jpg");

    expect(result).toEqual({
      type: "image",
      data: fakeBuffer.toString("base64"),
      mimeType: "image/webp",
    });
    expect(mockFetch).toHaveBeenCalledOnce();
    expect(mockFetch.mock.calls[0]?.[0]).toBe("https://images.rescuedogs.me/dogs/buddy_w320.webp");
    expect(mockedCache.setImage).toHaveBeenCalledOnce();
  });

  it("falls back to the original when the variant is missing", async () => {
    mockedCache.getImage.mockReturnValue(undefined);
    const fakeBuffer = Buffer.from("original");
    mockFetch
      .mockResolvedValueOnce(new Response("not found", { status: 404 }))
      .mockResolvedValueOnce(photo(fakeBuffer, "image/jpeg"));

    const result = await fetchDogImage("https://images.rescuedogs.me/dogs/buddy.jpg");

    expect(result).toEqual({ type: "image", data: fakeBuffer.toString("base64"), mimeType: "image/jpeg" });
    expect(mockFetch.mock.calls[1]?.[0]).toBe("https://images.rescuedogs.me/dogs/buddy.jpg");
  });

  // The URL is scraped from a rescue's site, so it may point anywhere
  it("never requests an image from another host", async () => {
    mockedCache.getImage.mockReturnValue(undefined);
    expect(await fetchDogImage("https://external-site.com/dog.jpg")).toBeNull();
    expect(mockFetch).not.toHaveBeenCalled();
  });

  it("follows no redirects", async () => {
    mockedCache.getImage.mockReturnValue(undefined);
    mockFetch.mockRejectedValue(new TypeError("fetch failed"));
    await fetchDogImage("https://images.rescuedogs.me/dogs/buddy.jpg");

    expect(mockFetch).toHaveBeenCalledTimes(2);
    for (const [, options] of mockFetch.mock.calls) {
      expect(options).toMatchObject({ redirect: "error" });
    }
  });

  it("stops reading a photo that is too large", async () => {
    mockedCache.getImage.mockReturnValue(undefined);
    let sent = 0;
    mockFetch.mockImplementation(
      async () =>
        new Response(
          new ReadableStream({
            pull(controller) {
              sent++;
              controller.enqueue(new Uint8Array(1024 * 1024));
            },
          })
        )
    );

    expect(await fetchDogImage("https://images.rescuedogs.me/dogs/buddy.jpg")).toBeNull();
    // The variant and the original, each cut off soon after 5 MB
    expect(sent).toBeLessThan(20);
    expect(mockedCache.setImage).not.toHaveBeenCalled();
  });

  it("returns null when the request fails", async () => {
    mockedCache.getImage.mockReturnValue(undefined);
    mockFetch.mockRejectedValue(new Error("Network error"));

    const result = await fetchDogImage("https://images.rescuedogs.me/dogs/buddy.jpg");
    expect(result).toBeNull();
  });
});

describe("fetchDogImages", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockFetch.mockReset();
  });

  it("fetches multiple images in parallel", async () => {
    mockedCache.getImage.mockReturnValue(undefined);
    const fakeBuffer = Buffer.from("image-data");
    mockFetch.mockImplementation(async () => photo(fakeBuffer));

    const results = await fetchDogImages([
      "https://images.rescuedogs.me/dogs/a.jpg",
      "https://images.rescuedogs.me/dogs/b.jpg",
    ]);

    expect(results).toHaveLength(2);
    expect(results[0]).not.toBeNull();
    expect(results[1]).not.toBeNull();
  });

  it("handles mixed results (some null, some success)", async () => {
    mockedCache.getImage.mockReturnValue(undefined);
    const fakeBuffer = Buffer.from("image-data");
    mockFetch.mockImplementation(async () => photo(fakeBuffer));

    const results = await fetchDogImages([
      "https://images.rescuedogs.me/dogs/a.jpg",
      null,
      undefined,
    ]);

    expect(results).toHaveLength(3);
    expect(results[0]).not.toBeNull();
    expect(results[1]).toBeNull();
    expect(results[2]).toBeNull();
  });

  it("returns empty array for empty input", async () => {
    const results = await fetchDogImages([]);
    expect(results).toEqual([]);
  });
});
