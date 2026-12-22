// @vitest-environment jsdom
import { act, cleanup, renderHook } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ReactNode } from "react";
import { DEFAULT_USER_PREFERENCES, useAppStore } from "@/lib/stores/app-store";
import { usePortfolio } from "./use-portfolio";
import { useWatchlist } from "./use-watchlist";

const { fetch } = vi.hoisted(() => ({ fetch: vi.fn() }));

// Every Supabase write succeeds; reads return no rows.
vi.mock("@/lib/supabase/client", () => {
  const chain: Record<string, unknown> = {};
  Object.assign(chain, {
    select: () => chain, update: () => chain, delete: () => chain, eq: () => chain, order: () => chain,
    insert: async () => ({ error: null }),
    then: (resolve: (value: { data: unknown[]; error: null }) => unknown) =>
      Promise.resolve(resolve({ data: [], error: null })),
  });
  return {
    isSupabaseConfigured: true,
    createClient: () => ({ from: () => chain, auth: { getUser: async () => ({ data: { user: { id: "alice" } } }) } }),
  };
});
vi.mock("@/lib/hooks/use-live-market", () => ({
  useLiveQuotes: () => ({ data: { data: [] }, isLoading: false }),
}));

describe("audit rows for holding and watchlist changes (#224, #238)", () => {
  let client: QueryClient;
  beforeEach(() => {
    client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    fetch.mockReset();
    fetch.mockImplementation(async () => new Response(JSON.stringify({ ok: true })));
    vi.stubGlobal("fetch", fetch);
    useAppStore.getState().setUser({ id: "alice", username: "alice", email: "alice@example.test",
      full_name: "Alice", role: "user", avatar_url: null, preferences: DEFAULT_USER_PREFERENCES });
  });
  afterEach(() => { cleanup(); client.clear(); useAppStore.getState().setUser(null); vi.unstubAllGlobals(); });
  const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;

  it("leaves trigger-owned events to the database instead of posting them to /api/audit-log", async () => {
    const holding = { ticker: "TCS.NS", company_name: "TCS", exchange: "NSE", quantity: 2, avg_buy_price: 10 };
    const { result } = renderHook(() => ({ portfolio: usePortfolio(), watchlist: useWatchlist() }), { wrapper });
    await act(async () => {
      await result.current.portfolio.upsertMutation.mutateAsync(holding);
      await result.current.portfolio.upsertMutation.mutateAsync({ ...holding, id: "holding" });
      await result.current.portfolio.removeMutation.mutateAsync("holding");
      await result.current.watchlist.addMutation.mutateAsync({ symbol: "TCS.NS", exchange: "NSE" });
      await result.current.watchlist.removeMutation.mutateAsync("watch");
      await result.current.watchlist.alertMutation.mutateAsync({ id: "watch", alertPrice: 12 });
      await result.current.watchlist.alertMutation.mutateAsync({ id: "watch", alertPrice: null });
    });
    const posted = fetch.mock.calls
      .filter(([url]) => url === "/api/audit-log")
      .map(([, init]) => JSON.parse((init as RequestInit).body as string).action_type);
    expect(posted).toEqual([]);
  });
});
