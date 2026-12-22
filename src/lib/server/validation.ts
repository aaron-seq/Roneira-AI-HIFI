/**
 * Request validation for the API route handlers.
 *
 * Extracted from `route.ts` files for the same reason as `market/timeframe.ts`:
 * Next.js validates the exports of a route module, so shared logic lives here.
 *
 * The enums below are the CHECK constraint values (or, for audit actions, the
 * client-postable subset) from
 * `supabase/migrations/001_initial_schema.sql`. Without them a bad value reached
 * Postgres and came back as a 500; validating here turns that into a 400, and
 * keeps unbounded JSON out of the append-only audit_log.
 */
import { z } from "zod";
import { MAX_QUOTE_SYMBOLS, SYMBOL_PATTERN } from "@/lib/market/constants";
import { TIMEFRAME_DAYS } from "@/lib/market/timeframe";
import { MAX_NEWS_QUERY_LENGTH } from "@/lib/news/classify";

/**
 * The audit_log.action_type values a client may post to /api/audit-log.
 * Holding, watchlist and price-alert changes are written only by database
 * triggers (#224, #238); LOGIN and RUN_PREDICTION only by server routes, and
 * SIGNUP only by the on_auth_user_created trigger, so a client cannot forge them.
 */
export const AUDIT_ACTION_TYPES = [
  "LOGOUT",
  "SETTINGS_CHANGE",
] as const;

/** audit_log.entity_type CHECK constraint. */
export const AUDIT_ENTITY_TYPES = [
  "portfolio",
  "watchlist",
  "prediction",
  "auth",
  "settings",
] as const;

/** Models actually served by FastAPI. The DB also permits the legacy FUNDAMENTAL value. */
export const PREDICTION_MODELS = [
  "LSTM",
  "RANDOM_FOREST",
  "GAN",
  "ENSEMBLE",
  "TECHNICAL",
  "PVD_MOMENTUM",
] as const;

const tickerSchema = z.string().trim().regex(SYMBOL_PATTERN, "invalid ticker symbol");

/** The comma-separated `symbols` parameter, parsed to a list. */
export const quoteSymbolsSchema = z
  .string()
  .transform((value) => value.split(",").map((symbol) => symbol.trim()).filter(Boolean))
  .pipe(z.array(tickerSchema).min(1).max(MAX_QUOTE_SYMBOLS));

/** Audit payloads are attacker-influenced JSON landing in an append-only table. */
const MAX_AUDIT_JSON_BYTES = 16_384;

const boundedJson = z
  .record(z.string(), z.unknown())
  .nullish()
  .refine(
    (value) =>
      value == null || JSON.stringify(value).length <= MAX_AUDIT_JSON_BYTES,
    { message: `payload exceeds ${MAX_AUDIT_JSON_BYTES} bytes` }
  );

export const auditEventSchema = z.object({
  action_type: z.enum(AUDIT_ACTION_TYPES),
  entity_type: z.enum(AUDIT_ENTITY_TYPES),
  // Column is UUID; a non-UUID string used to surface as a Postgres 500.
  // z.guid() accepts any hyphenated 8-4-4-4-12 hex id, all of which Postgres
  // accepts; zod 4's z.uuid() would also reject ids with non-RFC 9562
  // version/variant bits.
  entity_id: z.guid().nullish(),
  old_values: boundedJson,
  new_values: boundedJson,
});

export const predictRequestSchema = z.object({
  ticker: tickerSchema,
  timeframe: z.enum(
    Object.keys(TIMEFRAME_DAYS) as [string, ...string[]]
  ),
  model_type: z.enum(PREDICTION_MODELS).optional(),
});

/**
 * Stock search query.
 *
 * Bounded because `searchStocks` uses the lowercased query as its cache key
 * (`search:<q>` in market.ts), so an unbounded query space is an unbounded
 * cache. The character class matches what a real symbol or company name needs
 * and nothing else.
 */
export const searchQuerySchema = z
  .string()
  .trim()
  .min(1)
  .max(32)
  .regex(/^[A-Za-z0-9 .^=:&'’-]+$/, "invalid search query");

/** Each distinct value is a cache key and a NewsAPI call (100 a day on the free plan). */
export const newsQuerySchema = z.object({
  market: z.enum(["global", "india"]).default("global"),
  q: z.string().trim().max(MAX_NEWS_QUERY_LENGTH).default(""),
  page: z.coerce.number().int().min(1).max(5).default(1),
});

/** The password is not trimmed: signup stores it exactly as typed. */
export const loginRequestSchema = z.object({
  username: z.string().trim().toLowerCase().min(1),
  password: z.string().min(1),
});

export const historyQuerySchema = z.object({
  symbol: tickerSchema,
  interval: z
    .enum(["1min", "5min", "15min", "1hour", "1day", "1week"])
    .default("1day"),
  range: z
    .enum(["1month", "3month", "6month", "1year", "2year"])
    .default("6month"),
});

/** Flattens a ZodError into a single human-readable line for the 400 body. */
export function formatIssues(error: z.ZodError): string {
  return error.issues
    .map((issue) => {
      const path = issue.path.join(".");
      return path ? `${path}: ${issue.message}` : issue.message;
    })
    .join("; ");
}
