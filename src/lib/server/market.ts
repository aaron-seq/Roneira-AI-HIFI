import {
  COMMODITIES_FOREX_SECTIONS,
  MARKET_OVERVIEW_SECTIONS,
  MARKET_OVERVIEW_SYMBOLS,
  MOVER_SYMBOL_LIST,
  createSymbolConfig,
  getPeerConfigs,
  inferExchange,
} from "@/lib/market/constants";
import type {
  CandlePoint,
  MarketQuote,
  QuoteConfig,
  StockSearchResult,
} from "@/lib/market/types";
import { getCachedValue } from "@/lib/server/cache";
import { fetchMLJson, MLServiceError, reportMLServiceError } from "@/lib/server/ml";

const TWELVE_DATA_API_KEY = process.env.TWELVE_DATA_API_KEY || "";
const FINNHUB_API_KEY = process.env.FINNHUB_API_KEY || "";
const ALPHA_VANTAGE_API_KEY = process.env.ALPHA_VANTAGE_API_KEY || "";

type JsonRecord = Record<string, unknown>;

const QUOTE_TTL_MS = 60_000;
const SEARCH_TTL_MS = 5 * 60_000;
const HISTORY_TTL_MS = 5 * 60_000;
// The private ML endpoint rejects larger requests instead of truncating them.
const ML_QUOTE_BATCH_SIZE = 20;

export function toNumber(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) {
    return value;
  }

  if (typeof value === "string") {
    const sanitized = value.replace(/,/g, "");
    if (!sanitized.trim()) return null;
    const parsed = Number(sanitized);
    return Number.isFinite(parsed) ? parsed : null;
  }

  return null;
}

export function isUsEquitySymbol(symbol: string) {
  return !symbol.includes(".") && !symbol.startsWith("^") && !symbol.includes("=") && !symbol.endsWith("-USD");
}

export function getProviderSymbol(config: QuoteConfig): string | undefined {
  if (config.providerSymbol) {
    return config.providerSymbol;
  }

  if (config.assetType === "equity" && isUsEquitySymbol(config.symbol)) {
    return config.symbol;
  }

  return undefined;
}

async function fetchJson(
  url: string,
  headers: Record<string, string> = {}
): Promise<JsonRecord> {
  const response = await fetch(url, {
    headers: {
      Accept: "application/json",
      ...headers,
    },
    cache: "no-store",
    signal: AbortSignal.timeout(10_000),
  });

  if (!response.ok) {
    throw new Error(`Request failed with status ${response.status}`);
  }

  return (await response.json()) as JsonRecord;
}

export function unwrapTwelveQuotePayload(payload: JsonRecord): Map<string, JsonRecord> {
  if (typeof payload.symbol === "string") {
    return new Map([[payload.symbol, payload]]);
  }

  return new Map(
    Object.entries(payload)
      .filter(([, value]) => typeof value === "object" && value !== null)
      .map(([symbol, value]) => [
        symbol,
        {
          symbol,
          ...(value as JsonRecord),
        },
      ])
  );
}

function sessionDate(value: unknown): string | null {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const parsed = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value
    ? value
    : null;
}

function quoteProvenance(config: QuoteConfig, raw: JsonRecord) {
  let timestamp: string | null = null;
  const value = raw.timestamp;
  const numeric = toNumber(value);
  if (numeric !== null) {
    const parsed = new Date(numeric >= 1e12 ? numeric : numeric * 1000);
    if (Number.isFinite(parsed.getTime())) timestamp = parsed.toISOString();
  } else if (typeof value === "string" && /^\d{4}-\d{2}-\d{2}T.+(?:Z|[+-]\d{2}:\d{2})$/.test(value)) {
    const parsed = new Date(value);
    if (Number.isFinite(parsed.getTime())) timestamp = parsed.toISOString();
  }

  const configuredTimezone = config.exchange === "NSE" || config.exchange === "BSE"
    ? "Asia/Kolkata"
    : config.exchange === "NASDAQ" || config.exchange === "NYSE"
      ? "America/New_York"
      : null;
  const providerTimezone = raw.session_timezone ?? raw.exchange_timezone;
  let sessionTimezone = typeof providerTimezone === "string" ? providerTimezone : configuredTimezone;
  try {
    if (sessionTimezone) new Intl.DateTimeFormat("en-US", { timeZone: sessionTimezone }).format();
  } catch {
    sessionTimezone = null;
  }

  // Twelve Data's datetime is exchange-local; Yahoo daily bars supply an
  // explicit session date. A response envelope's receipt time cannot qualify.
  let date = sessionDate(raw.session_date);
  if (!date && typeof raw.datetime === "string" && sessionTimezone) {
    date = sessionDate(raw.datetime.slice(0, 10));
  }
  if (!date && timestamp && sessionTimezone) {
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone: sessionTimezone, year: "numeric", month: "2-digit", day: "2-digit",
    }).formatToParts(new Date(timestamp));
    const part = (type: string) => parts.find((entry) => entry.type === type)?.value;
    date = sessionDate(`${part("year")}-${part("month")}-${part("day")}`);
  }
  return { timestamp, sessionDate: date, sessionTimezone };
}

export function normalizeQuote(
  config: QuoteConfig,
  raw: JsonRecord,
  provider: MarketQuote["provider"]
): MarketQuote | null {
  const price =
    toNumber(raw.close) ??
    toNumber(raw.price) ??
    toNumber(raw.last) ??
    toNumber(raw.value);

  if (price === null) {
    return null;
  }

  const previousClose =
    toNumber(raw.previous_close) ??
    toNumber(raw.prev_close) ??
    toNumber(raw.previousClose);
  const observedChange = toNumber(raw.change);
  const observedPercent = toNumber(raw.percent_change) ?? toNumber(raw.change_percent);
  const validPrevious = previousClose !== null && previousClose > 0;
  const change = observedChange ?? (validPrevious ? price - previousClose : 0);
  const changePercent = observedPercent ?? (validPrevious ? (change / previousClose) * 100 : 0);
  // Numeric zero remains compatible with older quote consumers; stories and
  // valuation use these flags so absent comparisons never become flat moves.
  const changeAvailable = raw.change_available !== false && (observedChange !== null || validPrevious);
  const changePercentAvailable = raw.change_percent_available !== false
    && (observedPercent !== null || (validPrevious && changeAvailable));

  return {
    symbol: config.symbol,
    name:
      (typeof raw.name === "string" && raw.name) ||
      (typeof raw.shortName === "string" && raw.shortName) ||
      config.name,
    exchange:
      (typeof raw.exchange === "string" && raw.exchange) || config.exchange,
    assetType: config.assetType,
    currency:
      (typeof raw.currency === "string" && raw.currency) || config.currency,
    price,
    change,
    changePercent,
    changeAvailable,
    changePercentAvailable,
    high: toNumber(raw.high),
    low: toNumber(raw.low),
    open: toNumber(raw.open),
    previousClose,
    volume: toNumber(raw.volume),
    provider,
    ...quoteProvenance(config, raw),
  };
}

async function fetchTwelveQuotes(
  configs: QuoteConfig[]
): Promise<Map<string, MarketQuote>> {
  if (!TWELVE_DATA_API_KEY) {
    return new Map();
  }

  const providerMap = new Map<string, QuoteConfig>();
  const providerSymbols = configs
    .map((config) => {
      const providerSymbol = getProviderSymbol(config);
      if (!providerSymbol) {
        return null;
      }

      providerMap.set(providerSymbol, config);
      return providerSymbol;
    })
    .filter((value): value is string => Boolean(value));

  if (providerSymbols.length === 0) {
    return new Map();
  }

  try {
    const payload = await fetchJson(
      `https://api.twelvedata.com/quote?symbol=${encodeURIComponent(
        providerSymbols.join(",")
      )}&apikey=${TWELVE_DATA_API_KEY}`
    );
    const entries = unwrapTwelveQuotePayload(payload);
    const quotes = new Map<string, MarketQuote>();

    for (const [providerSymbol, entry] of entries) {
      const config = providerMap.get(providerSymbol);
      if (!config) {
        continue;
      }

      const normalized = normalizeQuote(config, entry, "twelve-data");
      if (normalized) {
        quotes.set(config.symbol, normalized);
      }
    }

    return quotes;
  } catch {
    return new Map();
  }
}

async function fetchMlQuotes(
  configs: QuoteConfig[]
): Promise<{ quotes: Map<string, MarketQuote>; failure?: MLServiceError }> {
  if (configs.length === 0) {
    return { quotes: new Map() };
  }

  const fallbackSymbols = Array.from(new Set(configs.map(
    (config) => config.fallbackSymbol ?? config.symbol
  )));

  const mlBySymbol = new Map<string, JsonRecord>();
  let failure: MLServiceError | undefined;
  // Preserve successful batches if another batch fails. Sequential requests
  // also bound provider fan-out to the backend's eight-worker pool.
  for (let offset = 0; offset < fallbackSymbols.length; offset += ML_QUOTE_BATCH_SIZE) {
    try {
      const batch = fallbackSymbols.slice(offset, offset + ML_QUOTE_BATCH_SIZE);
      const payload = await fetchMLJson<JsonRecord>(
        `/market-data?symbols=${encodeURIComponent(batch.join(","))}`
      );
      if (!Array.isArray(payload.data)) throw new MLServiceError("upstream_payload");
      const rows = payload.data;
      for (const row of rows) {
        if (typeof row === "object" && row !== null && typeof row.symbol === "string") {
          mlBySymbol.set(row.symbol, row as JsonRecord);
        }
      }
    } catch (error) {
      if (!(error instanceof MLServiceError)) throw error;
      failure ??= error;
      // Other batches can still supply holdings, FX rates, and alert symbols.
      if (error.status === 503) break;
    }
  }

  const quotes = new Map<string, MarketQuote>();
  for (const config of configs) {
    const raw = mlBySymbol.get(config.fallbackSymbol ?? config.symbol);
    if (!raw) {
      continue;
    }

    const normalized = normalizeQuote(config, raw, "yfinance");
    if (normalized) {
      quotes.set(config.symbol, normalized);
    }
  }

  return { quotes, failure };
}

/**
 * Provider fallback chain (per task.md guardrails):
 *   1. Twelve Data (`fetchTwelveQuotes`) is tried first for every symbol.
 *   2. Any symbol Twelve Data didn't return a quote for falls through to
 *      `fetchMlQuotes`, which asks the FastAPI service in `ml/` for a quote
 *      -- that service in turn falls back to yfinance when its own primary
 *      source misses. Known ML failures reject a fully unavailable result;
 *      successful empty responses and any usable partial quotes are retained.
 * Results are cached (`getCachedValue`, `QUOTE_TTL_MS` = 60s) so this chain
 * only runs on a cache miss, not on every request.
 */
export async function getNormalizedQuotes(
  configs: QuoteConfig[],
  ttlMs = QUOTE_TTL_MS
): Promise<MarketQuote[]> {
  const uniqueConfigs = Array.from(
    new Map(configs.map((config) => [config.symbol, config])).values()
  );

  return getCachedValue(
    `quotes:${uniqueConfigs.map((config) => config.symbol).join(",")}`,
    ttlMs,
    async () => {
      const twelveQuotes = await fetchTwelveQuotes(uniqueConfigs);
      const missing = uniqueConfigs.filter(
        (config) => !twelveQuotes.has(config.symbol)
      );
      const { quotes: fallbackQuotes, failure } = await fetchMlQuotes(missing);

      const quotes = uniqueConfigs
        .map((config) => twelveQuotes.get(config.symbol) ?? fallbackQuotes.get(config.symbol))
        .filter((quote): quote is MarketQuote => Boolean(quote));
      if (failure) {
        if (quotes.length === 0) throw failure;
        reportMLServiceError(failure);
      }
      return quotes;
    }
  );
}

function mapSectionQuotes(
  section: readonly QuoteConfig[],
  quotesBySymbol: Map<string, MarketQuote>
) {
  return section
    .map((config) => quotesBySymbol.get(config.symbol))
    .filter((quote): quote is MarketQuote => Boolean(quote));
}

/**
 * Biggest risers and fallers, each only among stocks that actually moved that
 * way. Taking the bottom five of one ranking listed stocks up 1% as "Top
 * Losers" on any broad up day.
 */
export function splitMovers(quotes: MarketQuote[], count = 5) {
  const ranked = quotes.filter((quote) => quote.changePercentAvailable !== false && Number.isFinite(quote.changePercent))
    .sort((left, right) => right.changePercent - left.changePercent);
  return {
    gainers: ranked.filter((quote) => quote.changePercent > 0).slice(0, count),
    losers: ranked.filter((quote) => quote.changePercent < 0).reverse().slice(0, count),
  };
}

export async function getMarketOverviewPayload() {
  const results = await Promise.allSettled([
    getNormalizedQuotes(MARKET_OVERVIEW_SYMBOLS),
    getNormalizedQuotes(MOVER_SYMBOL_LIST),
  ]);
  let failure: MLServiceError | undefined;
  const [overviewQuotes, moverQuotes] = results.map((result) => {
    if (result.status === "fulfilled") return result.value;
    if (!(result.reason instanceof MLServiceError)) throw result.reason;
    failure ??= result.reason;
    return [];
  });
  if (failure) {
    if (overviewQuotes.length === 0 && moverQuotes.length === 0) throw failure;
    reportMLServiceError(failure);
  }

  const overviewMap = new Map(
    overviewQuotes.map((quote) => [quote.symbol, quote])
  );
  return {
    data: overviewQuotes,
    sections: {
      india: mapSectionQuotes(MARKET_OVERVIEW_SECTIONS.india, overviewMap),
      us: mapSectionQuotes(MARKET_OVERVIEW_SECTIONS.us, overviewMap),
      europe: mapSectionQuotes(MARKET_OVERVIEW_SECTIONS.europe, overviewMap),
      special: mapSectionQuotes(MARKET_OVERVIEW_SECTIONS.special, overviewMap),
    },
    movers: splitMovers(moverQuotes),
    timestamp: new Date().toISOString(),
  };
}

export async function getCommoditiesForexPayload() {
  const configs = [
    ...COMMODITIES_FOREX_SECTIONS.commodities,
    ...COMMODITIES_FOREX_SECTIONS.forex,
    ...COMMODITIES_FOREX_SECTIONS.crypto,
  ];
  const quotes = await getNormalizedQuotes(configs);
  const quoteMap = new Map(quotes.map((quote) => [quote.symbol, quote]));

  return {
    data: quotes,
    sections: {
      commodities: mapSectionQuotes(
        COMMODITIES_FOREX_SECTIONS.commodities,
        quoteMap
      ),
      forex: mapSectionQuotes(COMMODITIES_FOREX_SECTIONS.forex, quoteMap),
      crypto: mapSectionQuotes(COMMODITIES_FOREX_SECTIONS.crypto, quoteMap),
    },
    timestamp: new Date().toISOString(),
  };
}

export async function getPeerComparisonPayload(symbol: string) {
  const peers = getPeerConfigs(symbol);
  const quotes = await getNormalizedQuotes(peers);
  return {
    peers: quotes,
    timestamp: new Date().toISOString(),
  };
}

// Providers list the same symbol under several descriptions (Finnhub returns
// RELIANCE.NS twice, as "RELIANCE INDUSTRIES LIMITED" and "Reliance Industries
// Ltd"). Collapse them so callers keying a list on `symbol` stay unique.
export function dedupeBySymbol(results: StockSearchResult[]): StockSearchResult[] {
  return Array.from(new Map(results.map((row) => [row.symbol, row])).values());
}

export class StockSearchError extends Error {
  readonly status: 502 | 503;

  constructor(readonly code: "SEARCH_NOT_CONFIGURED" | "SEARCH_UNAVAILABLE") {
    super(code === "SEARCH_NOT_CONFIGURED"
      ? "Stock search is not configured."
      : "Stock search is temporarily unavailable.");
    this.name = "StockSearchError";
    this.status = code === "SEARCH_NOT_CONFIGURED" ? 503 : 502;
  }
}

/**
 * NSE, BSE and US listings, the only ones the portfolio and watchlist tables
 * accept and the app prices. Other listings carry an exchange suffix (VOD.L) and
 * are dropped, as are crypto pairs (BTC-USD). US symbols have no suffix, apart
 * from share classes such as BRK.B.
 * Neither search provider says which US exchange a symbol trades on, so
 * inferExchange calls them all NASDAQ; NYSE shares its currency and session.
 */
const SUPPORTED_LISTING = /^(?!.*-USD$)[A-Z0-9&-]+(\.(NS|BO|A|B))?$/;

/** Throws StockSearchError, which is never cached, unless a provider answered. */
export async function searchStocks(query: string): Promise<StockSearchResult[]> {
  return getCachedValue(`search:${query.toLowerCase()}`, SEARCH_TTL_MS, async () => {
    let answered = false;

    if (FINNHUB_API_KEY) {
      try {
        const payload = await fetchJson(
          `https://finnhub.io/api/v1/search?q=${encodeURIComponent(
            query
          )}&token=${FINNHUB_API_KEY}`
        );
        if (!Array.isArray(payload.result)) throw new Error("No result list");
        answered = true;
        const mapped = (payload.result as JsonRecord[])
          .filter(
            (row) =>
              row.type === "Common Stock" ||
              row.type === "ETP" ||
              row.type === "ADR"
          )
          .map((row) => ({
            symbol: String(row.symbol || ""),
            name: String(row.description || row.symbol || ""),
            exchange: inferExchange(String(row.symbol || "")),
            type: String(row.type || "Equity"),
            provider: "finnhub" as const,
          }))
          .filter((row) => SUPPORTED_LISTING.test(row.symbol));

        // Dedupe before truncating so we return 8 distinct symbols, not 8 rows
        // that might collapse into fewer.
        const deduped = dedupeBySymbol(mapped).slice(0, 8);
        if (deduped.length > 0) {
          return deduped;
        }
      } catch {
        // Fall back to Alpha Vantage below.
      }
    }

    if (ALPHA_VANTAGE_API_KEY) {
      try {
        const payload = await fetchJson(
          `https://www.alphavantage.co/query?function=SYMBOL_SEARCH&keywords=${encodeURIComponent(
            query
          )}&apikey=${ALPHA_VANTAGE_API_KEY}`
        );
        // Over quota it answers 200 with a Note or Information text instead.
        if (!Array.isArray(payload.bestMatches)) throw new Error("No match list");
        return dedupeBySymbol(
          (payload.bestMatches as JsonRecord[])
            .map((row) => {
              // Alpha Vantage writes BSE listings as TCS.BSE; the rest of the app uses TCS.BO.
              const symbol = String(row["1. symbol"] || "").replace(/\.BSE$/, ".BO");
              return {
                symbol,
                name: String(row["2. name"] || symbol),
                exchange: inferExchange(symbol),
                type: String(row["3. type"] || "Equity"),
                currency:
                  typeof row["8. currency"] === "string"
                    ? row["8. currency"]
                    : undefined,
                provider: "alpha-vantage" as const,
              };
            })
            .filter((row) => SUPPORTED_LISTING.test(row.symbol))
        ).slice(0, 8);
      } catch {
        // Reported below unless Finnhub answered.
      }
    }

    if (answered) return [];
    throw new StockSearchError(
      FINNHUB_API_KEY || ALPHA_VANTAGE_API_KEY
        ? "SEARCH_UNAVAILABLE"
        : "SEARCH_NOT_CONFIGURED"
    );
  });
}

/** Calendar days per range, matching the yfinance periods /history uses in ml/app/main.py. */
const HISTORY_RANGE_DAYS: Record<string, number> = {
  "1month": 31,
  "3month": 92,
  "6month": 183,
  "1year": 366,
  "2year": 731,
};

async function fetchTwelveHistory(
  config: QuoteConfig,
  interval: string,
  range: string
): Promise<CandlePoint[]> {
  const providerSymbol = getProviderSymbol(config);
  if (!TWELVE_DATA_API_KEY || !providerSymbol) {
    return [];
  }

  try {
    // Interval names and start_date: https://twelvedata.com/docs/market-data/time-series
    // Ours match except hourly. With a start date and no outputsize the provider
    // returns every bar up to now, at most 5000: enough for each pair the UI sends.
    const startDate = new Date(Date.now() - HISTORY_RANGE_DAYS[range] * 86_400_000)
      .toISOString()
      .slice(0, 10);
    const payload = await fetchJson(
      `https://api.twelvedata.com/time_series?symbol=${encodeURIComponent(
        providerSymbol
      )}&interval=${encodeURIComponent(
        interval === "1hour" ? "1h" : interval
      )}&start_date=${startDate}&timezone=UTC&apikey=${TWELVE_DATA_API_KEY}`
    );
    const values = Array.isArray(payload.values)
      ? (payload.values as JsonRecord[])
      : [];

    return values
      .map((value) => {
        const time =
          (typeof value.datetime === "string" && value.datetime) ||
          (typeof value.date === "string" && value.date) ||
          null;
        const open = toNumber(value.open);
        const high = toNumber(value.high);
        const low = toNumber(value.low);
        const close = toNumber(value.close);
        const volume = toNumber(value.volume) ?? 0;

        if (!time || open === null || high === null || low === null || close === null) {
          return null;
        }

        return {
          time,
          open,
          high,
          low,
          close,
          volume,
        };
      })
      .filter((value): value is CandlePoint => Boolean(value))
      .reverse();
  } catch {
    return [];
  }
}

async function fetchMlHistory(
  config: QuoteConfig,
  interval: string,
  range: string
): Promise<CandlePoint[]> {
  const payload = await fetchMLJson<JsonRecord>(
    `/history?symbol=${encodeURIComponent(
      config.fallbackSymbol ?? config.symbol
    )}&interval=${encodeURIComponent(interval)}&range=${encodeURIComponent(
      range
    )}`,
    { symbolErrors: true }
  );
  if (!Array.isArray(payload.candles)) throw new MLServiceError("upstream_payload");
  const rows = payload.candles as JsonRecord[];

  return rows
    .map((value) => {
      const time = typeof value.time === "string" ? value.time : null;
      const open = toNumber(value.open);
      const high = toNumber(value.high);
      const low = toNumber(value.low);
      const close = toNumber(value.close);
      const volume = toNumber(value.volume) ?? 0;

      if (!time || open === null || high === null || low === null || close === null) {
        return null;
      }

      return {
        time,
        open,
        high,
        low,
        close,
        volume,
      };
    })
    .filter((value): value is CandlePoint => Boolean(value));
}

export async function getQuoteHistory(
  symbol: string,
  interval = "1day",
  range = "6month"
): Promise<CandlePoint[]> {
  const config = createSymbolConfig(symbol);
  return getCachedValue(
    `history:${config.symbol}:${interval}:${range}`,
    HISTORY_TTL_MS,
    async () => {
      const twelveHistory = await fetchTwelveHistory(config, interval, range);
      if (twelveHistory.length > 0) {
        return twelveHistory;
      }

      return fetchMlHistory(config, interval, range);
    }
  );
}
