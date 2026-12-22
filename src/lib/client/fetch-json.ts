import type { ProviderErrorCode } from "@/lib/market/types";
import type { MLServiceError } from "@/lib/server/ml";

/** A failed API response: the server's `error` text as message, plus HTTP status and stable `code`. */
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
    const { error: text, code } = (body ?? {}) as { error?: unknown; code?: unknown };
    const message = typeof text === "string" && text ? text : `Request failed: ${response.status}`;
    const error: RequestError = Object.assign(new Error(message), {
      status: response.status,
      code: typeof code === "string" ? code : undefined,
    });
    throw error;
  }

  return (await response.json()) as T;
}

/**
 * User-facing copy for a failed request. Retry is offered only for rate
 * limiting, server errors other than a configuration error, and failures
 * without a status (network, unknown).
 */
export function requestErrorCopy(error: unknown, fallback: string): { message: string; retry: boolean } {
  // Typed against the server's codes, so renaming one there fails to compile here.
  const { status, code } = (error ?? {}) as { status?: number; code?: MLServiceError["code"] | ProviderErrorCode };
  const notConfigured = code === "ML_SERVICE_CONFIGURATION_ERROR" ? "Market data"
    : code === "NEWS_NOT_CONFIGURED" ? "News"
    : code === "SEARCH_NOT_CONFIGURED" ? "Stock search"
    : null;
  if (notConfigured) {
    return { message: `${notConfigured} is not set up on this deployment yet. Retrying will not help until the site operator configures it.`, retry: false };
  }
  if (code === "SEARCH_INVALID_QUERY") {
    return { message: "Search with up to 32 letters, numbers, spaces or simple punctuation.", retry: false };
  }
  if (code === "ML_SYMBOL_NOT_FOUND" || code === "ML_INSUFFICIENT_DATA") {
    return { message: "No usable market history was found for this symbol. Check the ticker, or choose another stock or horizon.", retry: false };
  }
  if (status === 401) return { message: "Your session has expired. Sign in again to continue.", retry: false };
  if (status === 429) return { message: "Too many requests right now. Wait a minute, then try again.", retry: true };
  if (status !== undefined && status < 500) {
    return { message: "This request was not accepted. Check your selection, or reload the page.", retry: false };
  }
  return { message: fallback, retry: true };
}
