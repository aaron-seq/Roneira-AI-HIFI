import { afterEach, expect, it, vi } from "vitest";
import { fetchJson } from "./fetch-json";

afterEach(() => { vi.unstubAllGlobals(); });

it("keeps the status when a platform error page is HTML, not JSON", async () => {
  vi.stubGlobal("fetch", vi.fn(async () => new Response("<html>Gateway Timeout</html>", { status: 504 })));
  await expect(fetchJson("/api/market-data")).rejects.toMatchObject({ status: 504, message: "Request failed: 504" });
});
