// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, expect, it, vi } from "vitest";
import NewsPage from "./page";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

it.each([
  [503, "NEWS_NOT_CONFIGURED", /not set up on this deployment/i, false],
  [502, undefined, /temporarily unavailable/i, true],
])("explains why there is no news (%i %s)", async (status, code, copy, retry) => {
  vi.stubGlobal("fetch", vi.fn(async () => Response.json({ error: "x", code }, { status })));
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><NewsPage /></QueryClientProvider>);
  expect(await screen.findByText(copy)).toBeTruthy();
  expect(Boolean(screen.queryByRole("button", { name: /retry/i }))).toBe(retry);
});
