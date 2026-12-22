import { NextResponse } from "next/server";
import type { ProviderErrorCode } from "@/lib/market/types";
import { StockSearchError, searchStocks } from "@/lib/server/market";
import { rateLimit, tooManyRequests } from "@/lib/server/rate-limit";
import { searchQuerySchema } from "@/lib/server/validation";

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);

  // Bounded before it reaches searchStocks, which uses the query as a cache
  // key -- unbounded queries would mean an unbounded cache.
  const parsed = searchQuerySchema.safeParse(searchParams.get("q") || "");

  if (!parsed.success) {
    return NextResponse.json(
      { error: "Search text is empty, too long or has unsupported characters.", code: "SEARCH_INVALID_QUERY" satisfies ProviderErrorCode },
      { status: 400 }
    );
  }

  const query = parsed.data;

  // Backed by Alpha Vantage's 25-requests/day free tier when Finnhub misses;
  // this is typed-ahead from the UI, so it needs a ceiling.
  const limit = await rateLimit("search", request, 30, 60);
  if (!limit.ok) {
    return tooManyRequests(60);
  }

  try {
    const results = await searchStocks(query);
    return NextResponse.json({ results });
  } catch (error) {
    if (error instanceof StockSearchError) {
      console.error("Stock search failed:", error.code);
      return NextResponse.json(
        { error: error.message, code: error.code },
        { status: error.status }
      );
    }
    console.error("Stock search route error:", error);
    return NextResponse.json({ error: "Failed to search stocks" }, { status: 500 });
  }
}
