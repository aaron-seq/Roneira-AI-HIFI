// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ReactNode } from "react";
import { AuthSync } from "@/components/auth/AuthSync";
import { useAppStore } from "@/lib/stores/app-store";
import DashboardLayout from "./layout";
import PortfolioPage from "./portfolio/page";
import SettingsPage from "./settings/page";

const mock = vi.hoisted(() => ({ pathname: "", maybeSingle: vi.fn(), update: vi.fn() }));
vi.mock("next/navigation", () => ({ usePathname: () => mock.pathname, useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }) }));
vi.mock("@/components/shared/Sidebar", () => ({ Sidebar: () => null }));
vi.mock("@/components/shared/Header", () => ({ Header: () => null }));
vi.mock("@/components/ui/CommandPalette", () => ({ CommandPalette: () => null }));
vi.mock("@/lib/client/audit", () => ({ logAuditEvent: vi.fn(async () => undefined) }));
vi.mock("@/lib/supabase/client", () => ({
  isSupabaseConfigured: true,
  createClient: () => ({
    auth: {
      getUser: async () => ({ data: { user: { id: "demo", email: "demo@example.test", user_metadata: { username: "signup_name" } } }, error: null }),
      onAuthStateChange: () => ({ data: { subscription: { unsubscribe: vi.fn() } } }),
    },
    from: () => ({ select: () => ({ eq: () => ({ maybeSingle: mock.maybeSingle }) }), update: mock.update }),
  }),
}));

const stored = {
  id: "demo", username: "stored_name", full_name: "Stored Name", email: "demo@example.test", role: "user", avatar_url: null,
  preferences: { theme: "light", defaultMarket: "NYSE", newsFeed: [], defaultModel: "LSTM", notifications: { priceAlerts: false } },
};

function open(pathname: string, page: ReactNode) {
  mock.pathname = pathname;
  render(<QueryClientProvider client={new QueryClient()}><AuthSync /><DashboardLayout>{page}</DashboardLayout></QueryClientProvider>);
}

afterEach(() => { cleanup(); useAppStore.setState(useAppStore.getInitialState()); });

describe("dashboard while the first profile request is running", () => {
  let finish: (value: unknown) => void;
  beforeEach(() => {
    vi.clearAllMocks();
    mock.maybeSingle.mockImplementation(() => new Promise((resolve) => { finish = resolve; }));
  });
  const pending = async (pathname: string, page: ReactNode) => {
    open(pathname, page);
    await waitFor(() => expect(mock.maybeSingle).toHaveBeenCalled());
  };

  it("shows Settings as loading instead of asking to sign in again", async () => {
    await pending("/dashboard/settings", <SettingsPage />);
    expect(screen.queryByText(/sign in again/)).toBeNull();
    expect(screen.getByRole("status", { name: "Loading your account" })).toBeTruthy();

    finish({ data: stored, error: null });
    expect(await screen.findByDisplayValue("stored_name")).toBeTruthy();
    expect(screen.queryByRole("status", { name: "Loading your account" })).toBeNull();
  });

  it("shows Portfolio as loading instead of empty", async () => {
    await pending("/dashboard/portfolio", <PortfolioPage />);
    expect(screen.queryByText(/Add your first holding/)).toBeNull();
    expect(screen.getByRole("status", { name: "Loading your account" })).toBeTruthy();
  });

  it.each(["watchlist", "audit-log", "admin"])("holds back %s, which would look empty", async (page) => {
    await pending(`/dashboard/${page}`, <p>Nothing here yet</p>);
    expect(screen.queryByText("Nothing here yet")).toBeNull();
    expect(screen.getByRole("status", { name: "Loading your account" })).toBeTruthy();
  });

  it("does not hold back market pages", async () => {
    await pending("/dashboard/market-overview", <p>Market data</p>);
    expect(screen.getByText("Market data")).toBeTruthy();
    expect(screen.queryByRole("status", { name: "Loading your account" })).toBeNull();
  });
});

describe("dashboard after the profile fails to load", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mock.maybeSingle.mockResolvedValue({ data: null, error: { message: "upstream unavailable" } });
  });

  it("cannot save Settings until a retry loads the stored profile", async () => {
    open("/dashboard/settings", <SettingsPage />);
    expect((await screen.findByRole("alert")).textContent).toContain("Your profile could not be loaded");
    expect(screen.queryByRole("button", { name: "Save Changes" })).toBeNull();
    expect(screen.queryByDisplayValue("signup_name")).toBeNull();
    expect(mock.update).not.toHaveBeenCalled();

    let finish!: (value: unknown) => void;
    mock.maybeSingle.mockImplementation(() => new Promise((resolve) => { finish = resolve; }));
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect((await screen.findByRole<HTMLButtonElement>("button", { name: "Retrying..." })).disabled).toBe(true);
    await waitFor(() => expect(finish).toBeTypeOf("function"));
    finish({ data: stored, error: null });

    expect(await screen.findByDisplayValue("stored_name")).toBeTruthy();
    expect(screen.getByDisplayValue("NYSE (US)")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Save Changes" })).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it.each(["portfolio", "watchlist", "audit-log", "admin"])("hides %s, which would look empty", async (page) => {
    open(`/dashboard/${page}`, <p>Nothing here yet</p>);
    await screen.findByRole("alert");
    expect(screen.queryByText("Nothing here yet")).toBeNull();
  });

  it("keeps market pages available", async () => {
    open("/dashboard/market-overview", <p>Market data</p>);
    await screen.findByRole("alert");
    expect(screen.getByText("Market data")).toBeTruthy();
  });
});
