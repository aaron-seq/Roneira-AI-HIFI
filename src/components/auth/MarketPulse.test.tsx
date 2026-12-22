// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MarketPulse } from "./MarketPulse";

const UNAVAILABLE = "Index prices are temporarily unavailable.";

function renderWith(fetchMock: () => Promise<Response>) {
  vi.stubGlobal("fetch", vi.fn(fetchMock));
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MarketPulse />
    </QueryClientProvider>
  );
}

describe("MarketPulse", () => {
  afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

  it("says prices are unavailable when the response has no index quotes", async () => {
    renderWith(async () => Response.json({ data: [] }));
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
    expect(await screen.findByText("NIFTY 50")).toBeTruthy();
    expect(screen.queryByText(UNAVAILABLE)).toBeNull();
  });
});
