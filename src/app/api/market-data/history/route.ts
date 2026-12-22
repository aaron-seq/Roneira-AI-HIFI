import { NextResponse } from "next/server";
import { getQuoteHistory } from "@/lib/server/market";
import { rateLimit, tooManyRequests } from "@/lib/server/rate-limit";
import { mlServiceErrorResponse } from "@/lib/server/ml";
import { formatIssues, historyQuerySchema } from "@/lib/server/validation";

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const parsed = historyQuerySchema.safeParse({
    symbol: searchParams.get("symbol") ?? "",
    interval: searchParams.get("interval") || undefined,
    range: searchParams.get("range") || undefined,
  });

  if (!parsed.success) {
    return NextResponse.json(
      { error: formatIssues(parsed.error) },
      { status: 400 }
    );
  }

  const { symbol, interval, range } = parsed.data;

  // Same tight upstream quota as /api/market-data; chart history is one
  // provider call per (symbol, interval, range) combination.
  const limit = await rateLimit("market-data-history", request, 60, 60);
  if (!limit.ok) {
    return tooManyRequests(60);
  }

  try {
    const candles = await getQuoteHistory(symbol, interval, range);
    return NextResponse.json({
      symbol,
      interval,
      range,
      candles,
    });
  } catch (error) {
    const unavailable = mlServiceErrorResponse(error);
    if (unavailable) return unavailable;
    console.error("History route error:", error);
    return NextResponse.json(
      { error: "Failed to load chart history" },
      { status: 500 }
    );
  }
}
