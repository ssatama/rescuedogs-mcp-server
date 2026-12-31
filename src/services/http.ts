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
  /** How long the server may take to answer. */
  timeout: number;
  /** How long the body may take after that. A slow link needs more time for it. */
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
  const timer = setTimeout(giveUp, timeout);
  try {
    return await fetch(url.href, { headers, redirect, signal: controller.signal });
  } finally {
    clearTimeout(timer);
    // Has no effect once the body is read, and doesn't keep the process running
    setTimeout(giveUp, bodyTimeout).unref();
  }
}
