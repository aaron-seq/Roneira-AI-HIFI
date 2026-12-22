"use client";

import { useQuery } from "@tanstack/react-query";
import { MAX_QUOTE_SYMBOLS, SYMBOL_PATTERN } from "@/lib/market/constants";
import type { CandlePoint, MarketQuote, ScreenerResponse } from "@/lib/market/types";
import { useAppStore } from "@/lib/stores/app-store";
import { fetchJson } from "@/lib/client/fetch-json";

type MarketOverviewResponse = {
  data: MarketQuote[];
  sections: {
    india: MarketQuote[];
    us: MarketQuote[];
    europe: MarketQuote[];
    special: MarketQuote[];
  };
  movers: {
    gainers: MarketQuote[];
    losers: MarketQuote[];
  };
  timestamp: string;
};

type CommoditiesForexResponse = {
  data: MarketQuote[];
  sections: {
    commodities: MarketQuote[];
    forex: MarketQuote[];
    crypto: MarketQuote[];
  };
  timestamp: string;
};

export function useMarketOverviewData() {
  const userId = useAppStore((state) => state.user?.id ?? null);
  const authCacheEpoch = useAppStore((state) => state.authCacheEpoch);
  return useQuery({
    // Reattach after every auth cache clear, even when the final ID is unchanged.
    queryKey: ["market", "overview", userId, authCacheEpoch],
    queryFn: () =>
      fetchJson<MarketOverviewResponse>("/api/market-data?group=market-overview"),
    refetchInterval: 60_000,
  });
}

export function useCommoditiesForexData() {
  const userId = useAppStore((state) => state.user?.id ?? null);
  const authCacheEpoch = useAppStore((state) => state.authCacheEpoch);
  return useQuery({
    queryKey: ["market", "commodities-forex", userId, authCacheEpoch],
    queryFn: () =>
      fetchJson<CommoditiesForexResponse>(
        "/api/market-data?group=commodities-forex"
      ),
    refetchInterval: 60_000,
  });
}

export function useLiveQuotes(symbols: string[]) {
  const userId = useAppStore((state) => state.user?.id ?? null);
  const authCacheEpoch = useAppStore((state) => state.authCacheEpoch);
  // Holdings accept any ticker text. The route rejects a request that names one
  // malformed symbol, so leave those out: that row shows as unpriced, not the book.
  const uniqueSymbols = Array.from(
    new Set(symbols.map((symbol) => symbol.trim()).filter((symbol) => SYMBOL_PATTERN.test(symbol)))
  );

  return useQuery({
    queryKey: ["market", "quotes", uniqueSymbols.join(","), userId, authCacheEpoch],
    queryFn: async () => {
      const pages: MarketQuote[][] = [];
      let failure: unknown;
      // One at a time, so a long book does not multiply the load on the providers.
      for (let start = 0; start < uniqueSymbols.length; start += MAX_QUOTE_SYMBOLS) {
        const batch = uniqueSymbols.slice(start, start + MAX_QUOTE_SYMBOLS).join(",");
        try {
          const page = await fetchJson<{ data: MarketQuote[] }>(`/api/market-data?symbols=${encodeURIComponent(batch)}`);
          pages.push(page.data);
        } catch (error) {
          failure ??= error;
        }
      }
      // Symbols from a failed request show as unpriced; the rest keep their quotes.
      if (pages.length === 0) throw failure;
      return { data: pages.flat() };
    },
    enabled: uniqueSymbols.length > 0,
    refetchInterval: 60_000,
  });
}

export function useQuoteHistory(
  symbol: string | undefined,
  interval = "1day",
  range = "6month"
) {
  const userId = useAppStore((state) => state.user?.id ?? null);
  const authCacheEpoch = useAppStore((state) => state.authCacheEpoch);
  return useQuery({
    queryKey: ["market", "history", symbol, interval, range, userId, authCacheEpoch],
    queryFn: () =>
      fetchJson<{ candles: CandlePoint[] }>(
        `/api/market-data/history?symbol=${encodeURIComponent(
          symbol || ""
        )}&interval=${encodeURIComponent(interval)}&range=${encodeURIComponent(
          range
        )}`
      ),
    enabled: Boolean(symbol),
    refetchInterval: 5 * 60_000,
  });
}

export function useStockScreener() {
  const userId = useAppStore((state) => state.user?.id ?? null);
  const authCacheEpoch = useAppStore((state) => state.authCacheEpoch);
  return useQuery({
    queryKey: ["market", "screener", userId, authCacheEpoch],
    queryFn: () => fetchJson<ScreenerResponse>("/api/screener"),
    // The ML service itself caches this for 30 minutes; matching that here
    // avoids polling a mostly-static dataset every 60s like the price hooks.
    staleTime: 30 * 60_000,
    refetchInterval: 30 * 60_000,
  });
}

export function usePeerComparison(symbol: string | undefined) {
  const userId = useAppStore((state) => state.user?.id ?? null);
  const authCacheEpoch = useAppStore((state) => state.authCacheEpoch);
  return useQuery({
    queryKey: ["market", "peers", symbol, userId, authCacheEpoch],
    queryFn: () =>
      fetchJson<{ peers: MarketQuote[] }>(
        `/api/market-data?group=peer-comparison&symbol=${encodeURIComponent(
          symbol || ""
        )}`
      ),
    enabled: Boolean(symbol),
    staleTime: 60_000,
  });
}
