// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import AuditLogPage from "./page";

// The payload log_watchlist_change writes (migration 017), asserted in
// supabase/tests/single-audit-row.sql. A trigger has no request, so no IP or user agent.
const triggerRow = {
  id: "trigger-set", user_id: "alice", username: "alice", action_type: "PRICE_ALERT", entity_type: "watchlist",
  entity_id: "watch", old_values: { alert_price: null }, new_values: { ticker: "TCS.NS", alert_price: 3500 },
  ip_address: null, user_agent: null, created_at: "2026-12-20T10:00:00Z",
};
vi.mock("@/lib/hooks/use-audit-log", () => ({ useAuditLog: () => ({
  isLoading: false, isError: false,
  rows: [
    triggerRow,
    { ...triggerRow, id: "trigger-clear", old_values: { alert_price: 3500 }, new_values: { ticker: "TCS.NS", alert_price: null } },
    // Posted by the client before #238.
    { ...triggerRow, id: "client-set", ip_address: "192.0.2.1", user_agent: "test", created_at: "2026-10-20T10:00:00Z" },
  ],
}) }));
afterEach(cleanup);

it("renders trigger-written and older client-posted price alerts the same way", () => {
  render(<AuditLogPage />);
  expect(screen.getAllByText("Set a price alert on TCS at 3,500.00")).toHaveLength(2);
  expect(screen.getAllByText("Cleared the price alert on TCS")).toHaveLength(1);
});
