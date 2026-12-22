// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import WatchlistPage from "./page";

const push = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));
vi.mock("@/lib/hooks/use-watchlist", () => ({ useWatchlist: () => ({
  rows: [{ id: "row-1", ticker: "M&M.NS", name: "Mahindra & Mahindra", exchange: "NSE", price: 3300, changePercent: 1,
    notes: null, alert_price: null, alert_triggered_at: null, sort_order: 0, added_at: "2026-10-10" }],
  isLoading: false, isError: false, isFetching: false, refetch: vi.fn(),
  addMutation: { mutateAsync: vi.fn() }, alertMutation: { mutateAsync: vi.fn() },
  removeMutation: { mutateAsync: vi.fn(), isPending: false },
}) }));
vi.mock("@/components/shared/Sparkline", () => ({ Sparkline: () => null }));

const fetch = vi.fn();
function renderPage() {
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><WatchlistPage /></QueryClientProvider>);
}
beforeEach(() => {
  // jsdom has no native dialog lifecycle.
  HTMLDialogElement.prototype.showModal = function () { this.open = true; };
  HTMLDialogElement.prototype.close = function () { this.open = false; };
  push.mockReset();
  fetch.mockReset();
  vi.stubGlobal("fetch", fetch);
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

it("opens the predict page without paying for a prediction that page would discard", () => {
  renderPage();
  fireEvent.click(screen.getByRole("button", { name: "Predict M&M.NS" }));
  expect(push).toHaveBeenCalledExactlyOnceWith("/dashboard/predict?ticker=M%26M.NS");
  expect(fetch).not.toHaveBeenCalled();
});

it.each([
  [502, "SEARCH_UNAVAILABLE", /search is unavailable/i, true],
  [503, "SEARCH_NOT_CONFIGURED", /not set up on this deployment/i, false],
  [400, "SEARCH_INVALID_QUERY", /up to 32/i, false],
])("explains a failed stock search (%i %s) instead of showing no match", async (status, code, copy, retry) => {
  fetch.mockImplementation(async () => Response.json({ error: "x", code }, { status }));
  renderPage();
  fireEvent.click(screen.getAllByRole("button", { name: /add/i })[0]);
  fireEvent.change(screen.getByLabelText("Search stocks for your watchlist"), { target: { value: "apple" } });
  expect((await screen.findByRole("alert")).textContent).toMatch(copy);
  expect(screen.queryByText(/No stocks match/)).toBeNull();
  expect(Boolean(screen.queryByRole("button", { name: "Retry search" }))).toBe(retry);
});
