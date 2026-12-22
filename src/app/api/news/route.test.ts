import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/server/rate-limit", () => ({ rateLimit: async () => ({ ok: true }), tooManyRequests: vi.fn() }));

const news = async (query: string) =>
  (await import("./route")).GET(new Request(`https://app.example.test/api/news?${query}`));

let fetch: ReturnType<typeof vi.fn>;
beforeEach(async () => {
  vi.resetModules();
  vi.stubEnv("NEWS_API_KEY", "test-news-key");
  (await import("@/lib/server/cache")).clearCachedValue();
  fetch = vi.fn(async () => Response.json({ articles: [], totalResults: 0 }));
  vi.stubGlobal("fetch", fetch);
});
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

describe("GET /api/news", () => {
  it.each([
    ["a non-numeric page", "page=abc"],
    ["page zero", "page=0"],
    ["a fractional page", "page=1.5"],
    ["an out-of-range page", "page=999999"],
    ["an unknown market", "market=bogus"],
    ["an overlong query", `q=${"x".repeat(101)}`],
  ])("rejects %s with 400 and spends no provider quota", async (_label, query) => {
    expect((await news(query)).status).toBe(400);
    expect(fetch).not.toHaveBeenCalled();
  });

  it.each(["", "market=global&q=", "market=india&q=Reliance&page=2"])("accepts what the app sends: %j", async (query) => {
    expect((await news(query)).status).toBe(200);
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("scopes an India search to India", async () => {
    await news("market=india&q=Reliance");
    const sent = new URL(String(fetch.mock.calls[0][0])).searchParams.get("q");
    expect(sent).toBe("(Reliance) AND (India OR NSE OR BSE OR Sensex OR Nifty)");
  });

  it("reports a missing key as a configuration error, not as no news", async () => {
    vi.stubEnv("NEWS_API_KEY", "");
    const response = await news("market=global");
    expect(response.status).toBe(503);
    expect((await response.json()).code).toBe("NEWS_NOT_CONFIGURED");
    expect(fetch).not.toHaveBeenCalled();
  });
});
