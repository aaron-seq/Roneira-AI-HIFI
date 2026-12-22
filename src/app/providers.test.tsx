// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useQuery } from "@tanstack/react-query";
import { afterEach, describe, expect, it, vi } from "vitest";
import { fetchJson } from "@/lib/client/fetch-json";
import { usePredictionMutation } from "@/lib/hooks/use-prediction";
import { Providers } from "./providers";

vi.mock("@/components/auth/AuthSync", () => ({ AuthSync: () => null }));
vi.mock("@tanstack/react-query-devtools", () => ({ ReactQueryDevtools: () => null }));

function Predict() {
  const mutation = usePredictionMutation();
  return <>
    <button onClick={() => mutation.mutate({ ticker: "TCS.NS", timeframe: "1month", model_type: "ENSEMBLE" })}>run</button>
    {mutation.isError && <p role="alert">failed</p>}
  </>;
}
function Search() {
  const query = useQuery({ queryKey: ["probe"], queryFn: () => fetchJson("/api/probe"), retryDelay: 0 });
  return query.isError ? <p role="alert">failed</p> : null;
}
const failing = (status: number, code?: string) => {
  const fetch = vi.fn(async () => Response.json({ error: "x", code }, { status }));
  vi.stubGlobal("fetch", fetch);
  return fetch;
};

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe("app-wide retries", () => {
  // Each prediction request is a model inference, and a 429 only gets worse.
  it.each([502, 429])("sends a failed prediction once (%i)", async (status) => {
    const fetch = failing(status);
    render(<Providers><Predict /></Providers>);
    fireEvent.click(screen.getByRole("button", { name: "run" }));
    await screen.findByRole("alert", {}, { timeout: 5_000 });
    expect(fetch).toHaveBeenCalledTimes(1);
  }, 10_000);

  it.each([
    [400, "SEARCH_INVALID_QUERY", 1], [429, undefined, 1], [503, "NEWS_NOT_CONFIGURED", 1],
    [503, "SEARCH_NOT_CONFIGURED", 1], [502, "SEARCH_UNAVAILABLE", 3],
  ])("requests a query that fails with %i %s %i time(s)", async (status, code, calls) => {
    const fetch = failing(status, code);
    render(<Providers><Search /></Providers>);
    await screen.findByRole("alert", {}, { timeout: 5_000 });
    expect(fetch).toHaveBeenCalledTimes(calls);
  }, 10_000);
});
