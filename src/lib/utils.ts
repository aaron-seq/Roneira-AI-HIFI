import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

/** Merge Tailwind classes with conflict resolution */
export function cn(...inputs: ClassValue[]): string {
  return twMerge(clsx(inputs));
}

/**
 * Format a number as currency (INR or USD). `compact` abbreviates large
 * values in the currency's own convention: lakh/crore for INR (₹12.35L),
 * thousand/million for USD ($1.23M).
 */
export function formatCurrency(
  value: number,
  currency: "INR" | "USD" = "USD",
  { compact = false }: { compact?: boolean } = {}
): string {
  return new Intl.NumberFormat(currency === "INR" ? "en-IN" : "en-US", {
    style: "currency",
    currency,
    ...(compact
      ? { notation: "compact", minimumFractionDigits: 0, maximumFractionDigits: 2 }
      : { minimumFractionDigits: 2, maximumFractionDigits: 2 }),
  }).format(value);
}

/** Format a number as percentage */
export function formatPercent(value: number, decimals: number = 2): string {
  return `${value >= 0 ? "+" : ""}${value.toFixed(decimals)}%`;
}

/** Format a number for display (tabular, 2 decimal places) */
export function formatPrice(value: number): string {
  return new Intl.NumberFormat("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(value);
}

/** Get color class based on value (positive/negative) */
export function getPriceColor(value: number): string {
  if (value > 0) return "text-profit";
  if (value < 0) return "text-loss";
  return "text-[var(--color-text-muted)]";
}

/** Get signal badge class */
export function getSignalBadgeClass(
  signal: "STRONG_BUY" | "BUY" | "HOLD" | "SELL" | "STRONG_SELL"
): string {
  const map: Record<string, string> = {
    STRONG_BUY: "badge-strong-buy",
    BUY: "badge-buy",
    HOLD: "badge-hold",
    SELL: "badge-sell",
    STRONG_SELL: "badge-strong-sell",
  };
  return map[signal] || "badge-hold";
}

/** Determine if a ticker is Indian stock */
export function isIndianTicker(ticker: string): boolean {
  return ticker.endsWith(".NS") || ticker.endsWith(".BO");
}

/** Get currency for a ticker */
export function getTickerCurrency(ticker: string): "INR" | "USD" {
  return isIndianTicker(ticker) ? "INR" : "USD";
}
