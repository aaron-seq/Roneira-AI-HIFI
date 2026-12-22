import { afterEach, expect, it, vi } from "vitest";
import { fetchJson, requestErrorCopy } from "./fetch-json";

afterEach(() => { vi.unstubAllGlobals(); });

it("keeps the status when a platform error page is HTML, not JSON", async () => {
  vi.stubGlobal("fetch", vi.fn(async () => new Response("<html>Gateway Timeout</html>", { status: 504 })));
  await expect(fetchJson("/api/market-data")).rejects.toMatchObject({ status: 504, message: "Request failed: 504" });
});

it.each([
  [{ status: 503, code: "NEWS_NOT_CONFIGURED" }, /^News is not set up/, false],
  [{ status: 503, code: "SEARCH_NOT_CONFIGURED" }, /^Stock search is not set up/, false],
  [{ status: 400, code: "SEARCH_INVALID_QUERY" }, /up to 32/, false],
  [{ status: 502, code: "SEARCH_UNAVAILABLE" }, /^fallback$/, true],
])("explains %j", (error, message, retry) => {
  const copy = requestErrorCopy(error, "fallback");
  expect(copy.message).toMatch(message);
  expect(copy.retry).toBe(retry);
});
