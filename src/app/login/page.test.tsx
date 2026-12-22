// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import LoginPage from "./page";

const router = vi.hoisted(() => ({ push: vi.fn(), refresh: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => router }));
vi.mock("next/image", () => ({ default: () => <span aria-hidden="true" /> }));
vi.mock("@/components/auth/MarketPulse", () => ({ MarketPulse: () => null }));

const replace = vi.fn();

function signIn(response: Response) {
  vi.stubGlobal("fetch", vi.fn(async () => response));
  render(<LoginPage />);
  fireEvent.change(screen.getByPlaceholderText("Enter your username"), { target: { value: "demo" } });
  fireEvent.change(screen.getByPlaceholderText("Enter your password"), { target: { value: "example-only" } });
  fireEvent.click(screen.getByText("Sign In", { selector: "button" }));
}

beforeEach(() => { replace.mockClear(); vi.stubGlobal("location", { replace }); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

it("loads the dashboard as a full page, so the browser picks up the new session", async () => {
  signIn(Response.json({ ok: true }));
  await waitFor(() => expect(replace).toHaveBeenCalledWith("/dashboard/market-overview"));
});

it("stays on the page and says why when sign-in fails", async () => {
  signIn(Response.json({ error: "Invalid username or password" }, { status: 401 }));
  expect(await screen.findByText("Invalid username or password")).toBeTruthy();
  expect(replace).not.toHaveBeenCalled();
});
