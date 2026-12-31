const BODY_TIMEOUT = 30_000;

/** Undo the URL's percent-encoding, if the text is encoded at all. */
function decode(text: string): string {
  try {
    return decodeURIComponent(text);
  } catch {
    return text;
  }
}

interface GetOptions {
  headers: Record<string, string>;
  /** How long the server may stay silent, before the answer or in the middle of it. */
  timeout: number;
  /** How long the whole body may take. */
  bodyTimeout?: number;
  redirect?: "error";
}

/** Fetch a URL that may hold credentials. fetch itself refuses it, quoting them in the error. */
export async function get(
  address: string,
  { timeout, bodyTimeout = BODY_TIMEOUT, redirect, ...init }: GetOptions
): Promise<Response> {
  const url = new URL(address);
  const headers = { ...init.headers };
  if (url.username || url.password) {
    const credentials = `${decode(url.username)}:${decode(url.password)}`;
    headers.Authorization = `Basic ${Buffer.from(credentials).toString("base64")}`;
    url.username = url.password = "";
  }

  const controller = new AbortController();
  const giveUp = () => controller.abort(new DOMException("Timed out", "TimeoutError"));
  const silence = setTimeout(giveUp, timeout);
  let response: Response;
  try {
    response = await fetch(url.href, { headers, redirect, signal: controller.signal });
  } catch (error) {
    clearTimeout(silence);
    throw error;
  }
  if (!response.body) {
    clearTimeout(silence);
    return response;
  }

  // Neither timer keeps the process running, or has an effect once the body is read
  silence.refresh().unref();
  setTimeout(giveUp, bodyTimeout).unref();
  const body = response.body.pipeThrough(
    new TransformStream<Uint8Array, Uint8Array>({
      transform(chunk, stream) {
        silence.refresh();
        stream.enqueue(chunk);
      },
    })
  );
  return new Response(body, response);
}
