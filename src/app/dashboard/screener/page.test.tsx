// @vitest-environment jsdom
import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import type { ScreenerRow } from "@/lib/market/types";
import ScreenerPage from "./page";

const row = (ticker: string, technical_signal: string | null) =>
  ({ ticker, tier: "Large", longName: null, sector: null, technical_signal }) as ScreenerRow;

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock("@/lib/hooks/use-live-market", () => ({
  useStockScreener: () => ({
    data: { generated_at: "2026-12-01T00:00:00.123456+00:00", all: [row("FAIL.NS", null), row("OK.NS", "HOLD")] },
    isLoading: false,
    isError: false,
  }),
}));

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
