// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { DEFAULT_USER_PREFERENCES, useAppStore } from "@/lib/stores/app-store";
import SettingsPage from "./page";

const mock = vi.hoisted(() => ({ push: vi.fn(), refresh: vi.fn(), signOut: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => mock }));
vi.mock("@/lib/client/audit", () => ({ logAuditEvent: vi.fn(async () => undefined) }));
vi.mock("@/lib/supabase/client", () => ({ createClient: () => ({ auth: { signOut: mock.signOut } }) }));

beforeEach(() => {
  vi.clearAllMocks();
  useAppStore.getState().setUser({
    id: "demo", username: "demo", email: "demo@example.test", full_name: "Demo", role: "user",
    avatar_url: null, preferences: DEFAULT_USER_PREFERENCES,
  });
  render(<SettingsPage />);
});
afterEach(() => { cleanup(); useAppStore.getState().setUser(null); });

it("keeps the user signed in and says so when sign-out fails", async () => {
  mock.signOut.mockResolvedValue({ error: new Error("provider unavailable") });
  fireEvent.click(screen.getByRole("button", { name: "Sign Out" }));
  expect(await screen.findByText("Could not sign out. Please try again.")).toBeTruthy();
  expect(mock.push).not.toHaveBeenCalled();
  expect(useAppStore.getState().user?.id).toBe("demo");
});

it("goes to the login page once signed out", async () => {
  mock.signOut.mockResolvedValue({ error: null });
  fireEvent.click(screen.getByRole("button", { name: "Sign Out" }));
  await waitFor(() => expect(mock.push).toHaveBeenCalledWith("/login"));
  expect(useAppStore.getState().user).toBeNull();
});
