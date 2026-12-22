import {
  cn,
  formatCurrency,
  formatPercent,
  formatPrice,
  getPriceColor,
  getSignalBadgeClass,
  isIndianTicker,
  getTickerCurrency,
} from "@/lib/utils";

describe("cn", () => {
  it("merges class names", () => {
    expect(cn("a", "b")).toBe("a b");
  });

  it("drops falsy values", () => {
    expect(cn("a", false && "b", undefined, null, "c")).toBe("a c");
  });

  it("resolves conflicting tailwind utilities in favour of the last one", () => {
    expect(cn("p-2", "p-4")).toBe("p-4");
  });
});

describe("formatCurrency", () => {
  it("defaults to USD formatting", () => {
    expect(formatCurrency(1234.5)).toBe("$1,234.50");
  });

  it("formats INR using the Indian digit grouping", () => {
    expect(formatCurrency(1234567, "INR")).toBe("₹12,34,567.00");
  });

  it("always shows exactly two decimal places", () => {
    expect(formatCurrency(5)).toBe("$5.00");
    expect(formatCurrency(5.129)).toBe("$5.13");
  });

  it("abbreviates in each currency's own convention when compact", () => {
    expect(formatCurrency(1234567, "INR", { compact: true })).toBe("₹12.35L");
    expect(formatCurrency(1234567, "USD", { compact: true })).toBe("$1.23M");
  });

  // Node 22 pads to "₹0.00" without an explicit minimum; browsers do not, so the
  // server and client markup differed and React discarded the portfolio page.
  it("formats a compact zero the same on the server as in the browser", () => {
    expect(formatCurrency(0, "INR", { compact: true })).toBe("₹0");
  });

  it.each([
    ["USD", "-$1,234.56", "$0.00"],
    ["INR", "-₹1,234.56", "₹0.00"],
  ] as const)("keeps losses and zero amounts distinct in %s", (currency, loss, zero) => {
    expect(formatCurrency(-1234.56, currency)).toBe(loss);
    expect(formatCurrency(0, currency)).toBe(zero);
  });

  it("groups a crore in INR and retains losses in compact currency displays", () => {
    expect(formatCurrency(10_000_000, "INR")).toBe("₹1,00,00,000.00");
    expect(formatCurrency(-1_234_567, "INR", { compact: true })).toBe("-₹12.35L");
    expect(formatCurrency(-1_234_567, "USD", { compact: true })).toBe("-$1.23M");
  });
});

describe("formatPercent", () => {
  it("prefixes non-negative values with an explicit plus sign", () => {
    expect(formatPercent(2.5)).toBe("+2.50%");
    expect(formatPercent(0)).toBe("+0.00%");
  });

  it("keeps the native minus sign for negatives", () => {
    expect(formatPercent(-1.234)).toBe("-1.23%");
  });

  it("honours a custom decimal count", () => {
    expect(formatPercent(1.23456, 4)).toBe("+1.2346%");
  });

  it("supports whole-percent displays and does not label negative zero as a loss", () => {
    expect(formatPercent(5.4, 0)).toBe("+5%");
    expect(formatPercent(-5.4, 0)).toBe("-5%");
    expect(formatPercent(-0)).toBe("+0.00%");
  });
});

describe("formatPrice", () => {
  it("groups thousands and rounds to two decimals", () => {
    expect(formatPrice(1234.567)).toBe("1,234.57");
  });
});

describe("getPriceColor", () => {
  it("distinguishes gains, losses and flat values", () => {
    expect(getPriceColor(1)).toBe("text-profit");
    expect(getPriceColor(-1)).toBe("text-loss");
    expect(getPriceColor(0)).toBe("text-[var(--color-text-muted)]");
  });

  it("preserves the direction of small moves while negative zero stays neutral", () => {
    expect(getPriceColor(0.01)).toBe("text-profit");
    expect(getPriceColor(-0.01)).toBe("text-loss");
    expect(getPriceColor(-0)).toBe("text-[var(--color-text-muted)]");
  });
});

describe("getSignalBadgeClass", () => {
  it("maps every known signal to its badge", () => {
    expect(getSignalBadgeClass("STRONG_BUY")).toBe("badge-strong-buy");
    expect(getSignalBadgeClass("BUY")).toBe("badge-buy");
    expect(getSignalBadgeClass("HOLD")).toBe("badge-hold");
    expect(getSignalBadgeClass("SELL")).toBe("badge-sell");
    expect(getSignalBadgeClass("STRONG_SELL")).toBe("badge-strong-sell");
  });

  it("falls back to HOLD for an unrecognised signal", () => {
    expect(
      getSignalBadgeClass("UNKNOWN" as Parameters<typeof getSignalBadgeClass>[0])
    ).toBe("badge-hold");
  });
});

describe("isIndianTicker / getTickerCurrency", () => {
  it("recognises NSE and BSE suffixes", () => {
    expect(isIndianTicker("RELIANCE.NS")).toBe(true);
    expect(isIndianTicker("TCS.BO")).toBe(true);
  });

  it("treats plain US tickers as non-Indian", () => {
    expect(isIndianTicker("AAPL")).toBe(false);
  });

  it("derives the currency from the ticker suffix", () => {
    expect(getTickerCurrency("RELIANCE.NS")).toBe("INR");
    expect(getTickerCurrency("AAPL")).toBe("USD");
  });
});
