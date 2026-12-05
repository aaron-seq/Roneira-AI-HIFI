import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GET } from "./route";

type Row = Record<string, unknown>;
const db = vi.hoisted(() => ({
  user: null as { id: string } | null,
  tables: {} as Record<string, Row[]>,
  failing: new Set<string>(),
}));

// Minimal PostgREST-like fake: honours eq/limit/maybeSingle and count:"exact"/head.
function query(table: string) {
  const filters: Array<[string, unknown]> = [];
  let limit = Infinity;
  let count = false;
  let head = false;
  let cols = "";
  const run = () => {
    // Users queries are told apart so one can fail without breaking the caller's role lookup.
    const name = table !== "users" ? table
      : head ? (filters.length ? "admins-count" : "users-count")
      : cols.includes("created_at") ? "users-list" : "users";
    if (db.failing.has(name)) return { data: null, count: null, error: { message: `permission denied for table ${table}`, code: "42501" } };
    const rows = (db.tables[table] ?? []).filter((row) => filters.every(([k, v]) => row[k] === v));
    return { data: head ? null : rows.slice(0, limit), count: count ? rows.length : null, error: null };
  };
  const builder = {
    select(columns = "", opts?: { count?: string; head?: boolean }) { cols = columns; count = opts?.count === "exact"; head = Boolean(opts?.head); return builder; },
    eq(column: string, value: unknown) { filters.push([column, value]); return builder; },
    order() { return builder; },
    limit(n: number) { limit = n; return builder; },
    async maybeSingle() { const r = run(); return { ...r, data: r.data?.[0] ?? null }; },
    then(resolve: (value: unknown) => unknown, reject?: (reason: unknown) => unknown) { return Promise.resolve(run()).then(resolve, reject); },
  };
  return builder;
}

vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({
  auth: { getUser: async () => ({ data: { user: db.user } }) },
  from: query,
}) }));

beforeEach(() => {
  db.user = { id: "admin-0" };
  // 20 users, 3 of them admins (admin-0 is the caller); unequal so a swapped role filter fails.
  db.tables = {
    users: Array.from({ length: 20 }, (_, n) => ({
      id: n < 3 ? `admin-${n}` : `user-${n}`, username: `u${n}`, email: `u${n}@example.test`,
      role: n < 3 ? "admin" : "user", created_at: `2026-10-${String(n + 1).padStart(2, "0")}`,
    })),
    audit_log: [],
    prediction_history: Array.from({ length: 7 }, (_, n) => ({ id: `p${n}` })),
  };
  db.failing = new Set();
  vi.stubEnv("NODE_ENV", "production");
  vi.stubEnv("ML_BACKEND_URL", "https://ml.example.test");
  vi.stubEnv("ML_SERVICE_TOKEN", "");
});
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe("admin health probe", () => {
  it.each(["anonymous", "ordinary", "profile-less"])("checks %s identity before probing", async (actor) => {
    db.user = actor === "anonymous" ? null : { id: actor === "ordinary" ? "user-10" : "no-profile-row" };
    vi.stubEnv("ML_BACKEND_URL", "");
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);
    expect((await GET()).status).toBe(actor === "anonymous" ? 401 : 403);
    expect(fetch).not.toHaveBeenCalled();
  });

  it("does not require or send the token on public health", async () => {
    const health = { status: "healthy", uptime: 12, models_loaded: { random_forest: true } };
    const fetch = vi.fn(async () => Response.json(health));
    vi.stubGlobal("fetch", fetch);
    const timeout = vi.spyOn(AbortSignal, "timeout");
    const response = await GET();
    expect(response.status).toBe(200);
    expect((await response.json()).mlHealth).toEqual(health);
    const [url, init] = fetch.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://ml.example.test/health");
    expect(new Headers(init.headers).has("x-ml-service-token")).toBe(false);
    expect(timeout).toHaveBeenCalledWith(5_000);
  });

  it.each(["configuration", "upstream"])("retains the database overview after a %s failure", async (failure) => {
    if (failure === "configuration") vi.stubEnv("ML_BACKEND_URL", "");
    const fetch = vi.fn(async () => Response.json({}, { status: 503 }));
    vi.stubGlobal("fetch", fetch);
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const response = await GET();
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ predictionCount: 7, recentAudit: [], mlHealth: null });
    if (failure === "configuration") expect(fetch).not.toHaveBeenCalled();
  });
});

describe("admin overview totals", () => {
  beforeEach(() => { vi.stubGlobal("fetch", vi.fn(async () => Response.json({ status: "healthy" }))); });

  it("counts all users and admins, not just the bounded recent lists", async () => {
    db.tables.audit_log = Array.from({ length: 20 }, (_, n) => ({ id: `a${n}` }));
    const response = await GET();
    const body = await response.json();
    expect(response.status).toBe(200);
    expect({ userCount: body.userCount, adminCount: body.adminCount }).toEqual({ userCount: 20, adminCount: 3 });
    expect(body.recentUsers).toHaveLength(8);
    expect(body.recentAudit).toHaveLength(8);
  });

  it.each(["users", "users-list", "users-count", "admins-count", "audit_log", "prediction_history"])(
    "a failing %s query is an error, not 200 with zeros",
    async (name) => {
      db.failing.add(name);
      vi.spyOn(console, "error").mockImplementation(() => undefined);
      const response = await GET();
      expect(response.status).toBe(500);
      expect(await response.json()).toEqual({ error: "Failed to load admin overview" });
    },
  );
});
