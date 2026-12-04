/** A failed API response. Keeps the HTTP status and the server's stable `code`. */
export type RequestError = Error & { status: number; code?: string };

/** GETs `url`, or POSTs `postBody` as JSON when one is given. */
export async function fetchJson<T>(url: string, postBody?: unknown): Promise<T> {
  const response = await fetch(url, postBody === undefined
    ? { headers: { Accept: "application/json" } }
    : {
      method: "POST",
      headers: { Accept: "application/json", "Content-Type": "application/json" },
      body: JSON.stringify(postBody),
    });

  if (!response.ok) {
    const body: unknown = await response.json().catch(() => null);
    const code = (body as { code?: unknown } | null)?.code;
    const error: RequestError = Object.assign(new Error(`Request failed: ${response.status}`), {
      status: response.status,
      code: typeof code === "string" ? code : undefined,
    });
    throw error;
  }

  return (await response.json()) as T;
}

/**
 * User-facing copy for a failed request. `retry` is false where repeating the
 * same request cannot succeed; anything unrecognised gets the page's fallback.
 */
export function requestErrorCopy(error: unknown, fallback: string): { message: string; retry: boolean } {
  const { status, code } = (error ?? {}) as Partial<RequestError>;
  if (code === "ML_SERVICE_CONFIGURATION_ERROR") {
    return { message: "Market data is not set up on this deployment yet. Retrying will not help until the site operator configures it.", retry: false };
  }
  if (code === "ML_SYMBOL_NOT_FOUND" || code === "ML_INSUFFICIENT_DATA") {
    return { message: "No usable market history was found for this symbol. Check the ticker, or choose another stock or horizon.", retry: false };
  }
  if (status === 401) return { message: "Your session has expired. Sign in again to continue.", retry: false };
  if (status === 429) return { message: "Too many requests right now. Wait a minute, then try again.", retry: true };
  return { message: fallback, retry: true };
}
