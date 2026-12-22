import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  signIn: vi.fn(), audit: vi.fn(async () => ({ error: null })), eq: vi.fn(), limited: false,
  // What each client can see: the cookie-bound one is limited by row-level security.
  visible: { admin: null as object | null, session: null as object | null },
  lookupError: null as Error | null,
}));

function client(role: "admin" | "session") {
  const users = {
    select: () => users,
    eq: (...args: unknown[]) => { state.eq(...args); return users; },
    maybeSingle: async () => ({ data: state.lookupError ? null : state.visible[role], error: state.lookupError }),
  };
  return { from: (table: string) => table === "audit_log" ? { insert: state.audit } : users };
}
vi.mock("@supabase/ssr", () => ({ createServerClient: () => ({ auth: { signInWithPassword: state.signIn } }) }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => client("session") }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => client("admin") }));
vi.mock("@/lib/server/rate-limit", async (original) => ({
  ...(await original<typeof import("@/lib/server/rate-limit")>()),
  rateLimit: async () => ({ ok: !state.limited }),
}));

import { GET, POST } from "./route";

const url = "https://app.example.test/api/auth/username";
const post = (body: string) => POST(new NextRequest(url, { method: "POST", body }));
const login = (username: unknown = "alice", password: unknown = "pw") => post(JSON.stringify({ username, password }));
const available = (username: string) => GET(new NextRequest(`${url}?username=${username}`));
const authError = (status: number | undefined, code?: string) =>
  ({ data: {}, error: Object.assign(new Error("private upstream detail"), { status, code }) });
const INVALID = { error: "Invalid username or password" };

beforeEach(() => {
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://supabase.example.test");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "test-anon-key");
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  state.visible = { admin: { id: "user-1", email: "user@example.test" }, session: null };
  state.lookupError = null;
  state.limited = false;
  state.signIn.mockReset().mockResolvedValue({ data: {}, error: null });
  state.audit.mockClear();
  state.eq.mockClear();
});
afterEach(() => { vi.unstubAllEnvs(); vi.restoreAllMocks(); });

describe("POST /api/auth/username", () => {
  // `session: null` is a browser that is already signed in as somebody else.
  it("signs in with the exact password and records the login", async () => {
    const response = await login(" Alice ", " pw ");
    expect(response.status).toBe(200);
    expect(state.eq).toHaveBeenCalledWith("username", "alice");
    expect(state.signIn).toHaveBeenCalledWith({ email: "user@example.test", password: " pw " });
    expect(state.audit).toHaveBeenCalledWith(expect.objectContaining({ user_id: "user-1", action_type: "LOGIN" }));
  });

  // Supabase Auth answers a banned account before checking the password, so its
  // reply must look the same as a wrong password or an unknown username.
  it.each(["invalid_credentials", "user_banned"])("answers %s exactly like an unknown username", async (code) => {
    state.signIn.mockResolvedValue(authError(400, code));
    const rejected = await login();
    expect([rejected.status, await rejected.json()]).toEqual([401, INVALID]);

    state.visible.admin = null;
    const unknown = await login();
    expect([unknown.status, await unknown.json()]).toEqual([401, INVALID]);
    expect(state.audit).not.toHaveBeenCalled();
  });

  it("passes provider throttling on as 429 with a wait time", async () => {
    state.signIn.mockResolvedValue(authError(429, "over_request_rate_limit"));
    const response = await login();
    expect(response.status).toBe(429);
    expect(response.headers.get("retry-after")).toBe("60");
    expect((await response.json()).error).toMatch(/wait/i);
  });

  it("tells a user with the right password to confirm their email", async () => {
    state.signIn.mockResolvedValue(authError(400, "email_not_confirmed"));
    const response = await login();
    expect(response.status).toBe(403);
    expect((await response.json()).error).toMatch(/confirm your email/i);
  });

  it.each([[0], [undefined], [500], [503]])("reports an auth outage (status %s) as temporary", async (status) => {
    state.signIn.mockResolvedValue(authError(status));
    const response = await login();
    expect(response.status).toBe(503);
    const body = await response.json();
    expect(body.error).toMatch(/try again/i);
    expect(JSON.stringify(body)).not.toContain("private upstream detail");
  });

  it.each([
    ["malformed JSON", "{"], ["null", "null"], ["a number for the username", '{"username":1,"password":"pw"}'],
    ["a number for the password", '{"username":"alice","password":1}'], ["a blank username", '{"username":"  ","password":"pw"}'],
    ["no password", '{"username":"alice"}'],
  ])("rejects %s with 400", async (_label, body) => {
    const response = await post(body);
    expect(response.status).toBe(400);
    expect(state.signIn).not.toHaveBeenCalled();
  });
});

describe("GET /api/auth/username", () => {
  it("reports a taken name to a signed-in user who cannot read that row", async () => {
    expect(await (await available("alice")).json()).toEqual({ available: false });
  });

  it("reports a free name", async () => {
    state.visible.admin = null;
    expect(await (await available("nobody")).json()).toEqual({ available: true });
  });

  it("does not answer when the lookup fails, the name is too short or the caller is throttled", async () => {
    expect((await available("al")).status).toBe(400);
    state.lookupError = new Error("private upstream detail");
    const failed = await available("alice");
    expect(failed.status).toBe(500);
    expect(await failed.json()).not.toHaveProperty("available");
    state.limited = true;
    expect((await available("alice")).status).toBe(429);
  });
});
