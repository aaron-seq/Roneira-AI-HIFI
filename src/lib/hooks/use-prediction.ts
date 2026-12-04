"use client";

import { useMutation, useQuery } from "@tanstack/react-query";
import type { PredictionResult, StockSearchResult } from "@/lib/market/types";
import { useAppStore } from "@/lib/stores/app-store";
import { fetchJson } from "@/lib/client/fetch-json";

export function useStockSearch(query: string) {
  const trimmed = query.trim();
  const authCacheEpoch = useAppStore((state) => state.authCacheEpoch);

  return useQuery({
    queryKey: ["stocks", "search", trimmed, authCacheEpoch],
    queryFn: () =>
      fetchJson<{ results: StockSearchResult[] }>(
        `/api/stocks/search?q=${encodeURIComponent(trimmed)}`
      ),
    enabled: trimmed.length > 0,
    staleTime: 5 * 60_000,
  });
}

export function usePredictionMutation() {
  return useMutation({
    mutationFn: (payload: {
      ticker: string;
      timeframe: string;
      model_type: string;
    }) => fetchJson<PredictionResult>("/api/predict", payload),
  });
}
