import { IMAGE_BASE_URL, IMAGE_VARIANT_WIDTHS } from "../constants.js";
import { cacheService } from "./cache-service.js";
import { get } from "./http.js";
import type { ImagePreset } from "../types.js";

const IMAGE_TIMEOUT = 5000; // 5 seconds
// Bounds memory: a variant is about 100 KB, an original a few MB at most
const IMAGE_MAX_BYTES = 5 * 1024 * 1024;

// The API's photo URLs are on our CDN, except that a photo which couldn't be
// copied there keeps the URL scraped from the rescue's site. That one may point
// anywhere, a private network included, so it is never requested.
const IMAGE_ORIGINS = new Set(["https://images.rescuedogs.me"]);
if (URL.canParse(IMAGE_BASE_URL)) IMAGE_ORIGINS.add(new URL(IMAGE_BASE_URL).origin);

type ImageMimeType = "image/jpeg" | "image/png" | "image/webp" | "image/gif";

export interface ImageContent {
  type: "image";
  data: string;
  mimeType: ImageMimeType;
}

const KNOWN_MIME_TYPES: readonly ImageMimeType[] = ["image/jpeg", "image/png", "image/webp", "image/gif"];

function mimeTypeOf(contentType: unknown): ImageMimeType {
  const type = (String(contentType ?? "").split(";")[0] ?? "").trim().toLowerCase();
  return (KNOWN_MIME_TYPES as readonly string[]).includes(type) ? (type as ImageMimeType) : "image/jpeg";
}

/**
 * The pre-generated WebP variant of an images.rescuedogs.me photo:
 * https://images.rescuedogs.me/a/rex_1.jpg -> https://images.rescuedogs.me/a/rex_1_w320.webp
 * Null for any other host.
 * @internal Exported for unit testing only.
 */
export function buildVariantUrl(
  originalUrl: string,
  preset: ImagePreset
): string | null {
  if (!originalUrl) return null;

  try {
    const url = new URL(originalUrl);
    if (!IMAGE_ORIGINS.has(url.origin)) return null;

    // An old transformation URL: keep only the original path
    const path = url.pathname.replace(/^\/cdn-cgi\/image\/[^/]+/, "");
    const slash = path.lastIndexOf("/");
    const dot = path.lastIndexOf(".");
    const base = dot > slash ? path.slice(0, dot) : path;
    return `${IMAGE_BASE_URL}${base}_w${IMAGE_VARIANT_WIDTHS[preset]}.webp`;
  } catch {
    return null;
  }
}

async function download(url: string): Promise<{ data: string; mimeType: ImageMimeType }> {
  const response = await get(url, {
    headers: { Accept: "image/webp,image/jpeg,image/png,image/*" },
    redirect: "error",
    timeout: IMAGE_TIMEOUT,
  });
  if (!response.ok || !response.body) {
    await response.body?.cancel();
    throw new Error(`No photo (${response.status})`);
  }

  const chunks: Uint8Array[] = [];
  let size = 0;
  for await (const chunk of response.body) {
    size += chunk.byteLength;
    // Leaving the loop also closes the connection
    if (size > IMAGE_MAX_BYTES) throw new Error("Photo too large");
    chunks.push(chunk);
  }
  return {
    data: Buffer.concat(chunks).toString("base64"),
    mimeType: mimeTypeOf(response.headers.get("content-type")),
  };
}

export async function fetchDogImage(
  imageUrl: string | null | undefined,
  preset: ImagePreset = "thumbnail"
): Promise<ImageContent | null> {
  if (!imageUrl) return null;

  const cacheKey = `${imageUrl}:${preset}:variant`;

  // Check cache first
  const cached = cacheService.getImage(cacheKey);
  if (cached) {
    return { type: "image", ...(JSON.parse(cached) as { data: string; mimeType: ImageMimeType }) };
  }

  const variantUrl = buildVariantUrl(imageUrl, preset);
  if (!variantUrl) return null;

  // The variant, else the original (a photo whose variants are missing)
  for (const url of [variantUrl, imageUrl]) {
    try {
      const image = await download(url);
      cacheService.setImage(cacheKey, JSON.stringify(image));
      return { type: "image", ...image };
    } catch {
      // Try the next URL
    }
  }
  // Graceful degradation - return null if image fetch fails
  return null;
}

export async function fetchDogImages(
  imageUrls: (string | null | undefined)[],
  preset: ImagePreset = "thumbnail"
): Promise<(ImageContent | null)[]> {
  // Use Promise.all for parallel fetching
  return Promise.all(imageUrls.map((url) => fetchDogImage(url, preset)));
}
