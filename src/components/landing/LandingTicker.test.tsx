// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, describe, expect, it, vi } from "vitest";
import { LandingTicker } from "./LandingTicker";

const UNAVAILABLE = "Live market data is temporarily unavailable.";

function renderWith(fetchMock: () => Promise<Response>) {
  vi.stubGlobal("fetch", vi.fn(fetchMock));
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <LandingTicker />
    </QueryClientProvider>
  );
}

describe("LandingTicker", () => {
  afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

  it("says prices are unavailable when the response has none of the indices shown", async () => {
    renderWith(async () => Response.json({ data: [{ symbol: "^FTSE", name: "FTSE 100", price: 8000, changePercent: 1 }] }));
    expect(await screen.findByText(UNAVAILABLE)).toBeTruthy();
  });

  it("says prices are unavailable when the request fails", async () => {
    renderWith(async () => Response.json({ error: "down" }, { status: 503 }));
    expect(await screen.findByText(UNAVAILABLE)).toBeTruthy();
  });

  it("does not claim prices are unavailable while they load", () => {
    renderWith(() => new Promise(() => {}));
    expect(screen.queryByText(UNAVAILABLE)).toBeNull();
  });

  it("shows the quotes it has", async () => {
    renderWith(async () =>
      Response.json({ data: [{ symbol: "^NSEI", name: "NIFTY 50", price: 24810.4, changePercent: 0.62 }] })
    );
    expect(await screen.findAllByText("NIFTY 50")).toHaveLength(2);
    expect(screen.queryByText(UNAVAILABLE)).toBeNull();
  });
});
