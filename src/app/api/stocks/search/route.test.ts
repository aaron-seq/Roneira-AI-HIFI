import { readFileSync } from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/server/rate-limit", () => ({ rateLimit: async () => ({ ok: true }), tooManyRequests: vi.fn() }));

const listing = (symbol: string) => ({ symbol, description: symbol, type: "Common Stock" });
const match = (symbol: string, region: string) => ({ "1. symbol": symbol, "2. name": symbol, "3. type": "Equity", "4. region": region });
const network = async () => { throw new TypeError("fetch failed"); };

async function search(query: string) {
  const { GET } = await import("./route");
  const response = await GET(new Request(`https://app.example.test/api/stocks/search?q=${encodeURIComponent(query)}`));
  return { status: response.status, body: await response.json() };
}

beforeEach(async () => {
  vi.resetModules();
  vi.stubEnv("FINNHUB_API_KEY", "test-finnhub-key");
  vi.stubEnv("ALPHA_VANTAGE_API_KEY", "");
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  (await import("@/lib/server/cache")).clearCachedValue();
});
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe("search availability", () => {
  it("reports missing provider keys as a configuration error", async () => {
    vi.stubEnv("FINNHUB_API_KEY", "");
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);
    expect(await search("apple")).toMatchObject({ status: 503, body: { code: "SEARCH_NOT_CONFIGURED" } });
    expect(fetch).not.toHaveBeenCalled();
  });

  it("reports a provider failure and does not cache it", async () => {
    const fetch = vi.fn().mockImplementationOnce(network)
      .mockImplementation(async () => Response.json({ result: [listing("AAPL")] }));
    vi.stubGlobal("fetch", fetch);
    expect(await search("apple")).toMatchObject({ status: 502, body: { code: "SEARCH_UNAVAILABLE" } });
    expect(await search("apple")).toMatchObject({ status: 200, body: { results: [{ symbol: "AAPL" }] } });
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it.each(["Note", "Information"])("reports an Alpha Vantage throttle body (%s) as unavailable", async (field) => {
    vi.stubEnv("FINNHUB_API_KEY", "");
    vi.stubEnv("ALPHA_VANTAGE_API_KEY", "test-av-key");
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ [field]: "25 requests per day" })));
    expect(await search("apple")).toMatchObject({ status: 502, body: { code: "SEARCH_UNAVAILABLE" } });
  });

  it("falls back to Alpha Vantage when Finnhub fails", async () => {
    vi.stubEnv("ALPHA_VANTAGE_API_KEY", "test-av-key");
    vi.stubGlobal("fetch", vi.fn(async (input: string) => input.includes("finnhub")
      ? network() : Response.json({ bestMatches: [match("IBM", "United States")] })));
    expect(await search("ibm")).toMatchObject({ status: 200, body: { results: [{ symbol: "IBM" }] } });
  });

  it("still returns an empty list when a provider answered with no match", async () => {
    vi.stubEnv("ALPHA_VANTAGE_API_KEY", "test-av-key");
    vi.stubGlobal("fetch", vi.fn(async (input: string) => input.includes("finnhub")
      ? Response.json({ count: 0, result: [] }) : network()));
    expect(await search("zzzz")).toEqual({ status: 200, body: { results: [] } });
  });
});

describe("search queries", () => {
  it.each(["", "a".repeat(33), "<script>"])("rejects %j with 400 and no provider call", async (query) => {
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);
    expect(await search(query)).toMatchObject({ status: 400, body: { code: "SEARCH_INVALID_QUERY" } });
    expect(fetch).not.toHaveBeenCalled();
  });

  it.each(["L'Oreal", "McDonald’s"])("accepts the apostrophe in %s", async (query) => {
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ result: [listing("LRLCY")] })));
    expect(await search(query)).toMatchObject({ status: 200, body: { results: [{ symbol: "LRLCY" }] } });
  });
});

describe("search listings", () => {
  // The set the portfolio and watchlist tables accept, read from the migration.
  const migration = readFileSync(path.resolve(import.meta.dirname, "../../../../../supabase/migrations/001_initial_schema.sql"), "utf8");
  const allowed = migration.match(/exchange TEXT NOT NULL CHECK \(exchange IN \(([^)]*)\)\)/)![1]
    .split(",").map((value) => value.trim().replace(/'/g, ""));

  it("keeps Indian and US listings and drops the rest (Finnhub)", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ result:
      ["VOD.L", "OR.PA", "SHOP.TO", "ABC-USD", "AAPL", "BRK.B", "M&M.NS", "500325.BO"].map(listing) })));
    const { body } = await search("a");
    expect(body.results.map((row: { symbol: string; exchange: string }) => [row.symbol, row.exchange])).toEqual([
      ["AAPL", "NASDAQ"], ["BRK.B", "NASDAQ"], ["M&M.NS", "NSE"], ["500325.BO", "BSE"],
    ]);
    for (const row of body.results) expect(allowed).toContain(row.exchange);
  });

  it("maps Alpha Vantage symbols to ones the app can price and store", async () => {
    vi.stubEnv("FINNHUB_API_KEY", "");
    vi.stubEnv("ALPHA_VANTAGE_API_KEY", "test-av-key");
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ bestMatches: [
      match("IBM", "United States"), match("TCS.BSE", "India/Bombay"), match("TSCO.LON", "United Kingdom"),
    ] })));
    const { body } = await search("a");
    expect(body.results.map((row: { symbol: string; exchange: string }) => [row.symbol, row.exchange])).toEqual([
      ["IBM", "NASDAQ"], ["TCS.BO", "BSE"],
    ]);
    for (const row of body.results) expect(allowed).toContain(row.exchange);
  });
});
