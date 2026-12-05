// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { PredictionPreview } from "./PredictionPreview";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function stubPredict(status: number, body: object = {}) {
  vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify(body), { status })));
}

describe("PredictionPreview", () => {
  it("states that sign-in is required", () => {
    render(<PredictionPreview />);
    expect(screen.getByText("Real inference, sign-in required")).toBeTruthy();
  });

  it("points a signed-out visitor to sign-in instead of reporting an outage", async () => {
    stubPredict(401);
    render(<PredictionPreview />);
    fireEvent.click(screen.getByRole("button", { name: "Predict AAPL" }));
    const link = await screen.findByRole("link", { name: "Sign in" });
    expect(link.getAttribute("href")).toBe("/login");
    expect(screen.queryByText(/Couldn't reach the prediction model/)).toBeNull();
  });

  it("reports a backend failure as unavailability", async () => {
    stubPredict(503);
    render(<PredictionPreview />);
    fireEvent.click(screen.getByRole("button", { name: "Predict AAPL" }));
    expect(await screen.findByText(/Couldn't reach the prediction model/)).toBeTruthy();
    expect(screen.queryByRole("link", { name: "Sign in" })).toBeNull();
  });

  it("shows the estimate for a signed-in visitor", async () => {
    stubPredict(200, {
      ticker: "AAPL",
      timeframe: "3month",
      predicted_price: 210.5,
      price_change_percent: 4.2,
      confidence: 61,
      short_term_signal: { signal: "BUY", score: 6.8 },
    });
    render(<PredictionPreview />);
    fireEvent.click(screen.getByRole("button", { name: "Predict AAPL" }));
    expect(await screen.findByText("$210.50")).toBeTruthy();
    expect(screen.queryByRole("link", { name: "Sign in" })).toBeNull();
  });

  it("discloses a fallback reference instead of presenting it as a HOLD forecast", async () => {
    stubPredict(200, {
      ticker: "AAPL",
      timeframe: "3month",
      predicted_price: 190,
      price_change_percent: 0,
      confidence: 0,
      short_term_signal: { signal: "HOLD", score: 5 },
      fallback: true,
      fallback_reason: "no_eligible_models",
    });
    render(<PredictionPreview />);
    fireEvent.click(screen.getByRole("button", { name: "Predict AAPL" }));
    expect(await screen.findByText(/No compatible model was available/)).toBeTruthy();
    expect(screen.queryByText("HOLD")).toBeNull();
    expect(screen.queryByText("$190.00")).toBeNull();
  });
});
