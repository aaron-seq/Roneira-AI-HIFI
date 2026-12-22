// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { ScreenerRow } from "@/lib/market/types";
import ScreenerPage from "./page";

const row = (ticker: string, technical_signal: string | null) =>
  ({ ticker, tier: "Large", longName: null, sector: null, technical_signal }) as ScreenerRow;

const mock = vi.hoisted(() => ({ screener: vi.fn(), refetch: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock("@/lib/hooks/use-live-market", () => ({ useStockScreener: mock.screener }));

beforeEach(() => {
  vi.resetAllMocks();
  mock.screener.mockReturnValue({
    data: { generated_at: "2026-12-01T00:00:00.123456+00:00", all: [row("FAIL.NS", null), row("OK.NS", "HOLD")] },
    isLoading: false,
    isError: false,
  });
});
afterEach(cleanup);

it("labels an unavailable technical signal as unavailable instead of HOLD", () => {
  render(<ScreenerPage />);
  const failed = screen.getByText("FAIL.NS").closest("tr")!;
  expect(within(failed).getByText("Unavailable")).toBeTruthy();
  expect(failed.textContent).not.toContain("HOLD");
  expect(within(screen.getByText("OK.NS").closest("tr")!).getByText("HOLD")).toBeTruthy();
});

it("shows when the data was generated", () => {
  render(<ScreenerPage />);
  expect(screen.getByText(/^Updated/).textContent).toBe(`Updated ${new Date(Date.UTC(2026, 11, 1)).toLocaleTimeString()}`);
});

it.each([
  ["configuration error", 503, "ML_SERVICE_CONFIGURATION_ERROR", /not set up on this deployment/, false],
  ["expired session", 401, undefined, /session has expired/, false],
  ["rate limit", 429, undefined, /Too many requests/, true],
  ["outage", 502, "ML_SERVICE_UNAVAILABLE", /Screener data could not be loaded/, true],
])("explains a failed load: %s", (_, status, code, message, retry) => {
  const error = Object.assign(new Error("server text"), { status, code });
  mock.screener.mockReturnValue({ data: undefined, isLoading: false, isError: true, isFetching: false, error, refetch: mock.refetch });
  render(<ScreenerPage />);
  const alert = screen.getByRole("alert");
  expect(alert.textContent).toMatch(message);
  expect(alert.textContent).not.toMatch(/cold-start|server text/);
  const button = within(alert).queryByRole("button", { name: "Retry screener" });
  expect(button !== null).toBe(retry);
  if (button) {
    fireEvent.click(button);
    expect(mock.refetch).toHaveBeenCalledOnce();
  }
});
