import {
  createSymbolConfig,
  getPeerConfigs,
  inferAssetType,
  inferCurrency,
  inferExchange,
  marketOf,
} from "@/lib/market/constants";

describe("market symbol helpers", () => {
  it.each([
    ["RELIANCE.NS", "NSE"],
    ["TCS.BO", "BSE"],
    ["^NSEI", "INDEX"],
    ["BTC-USD", "CRYPTO"],
    ["EURUSD=X", "FX"],
    ["GC=F", "FUTURES"],
    ["AAPL", "NASDAQ"],
  ])("classifies %s as %s for provider configuration", (symbol, exchange) => {
    expect(inferExchange(symbol)).toBe(exchange);
  });

  it("maps exchanges to the market whose close triggers the alert run", () => {
    expect(marketOf("NSE")).toBe("india");
    expect(marketOf("BSE")).toBe("india");
    expect(marketOf("NASDAQ")).toBe("us");
    expect(marketOf("NYSE")).toBe("us");
  });

  it("normalizes common US equity symbols for provider usage", () => {
    const config = createSymbolConfig("AAPL");
    expect(config.assetType).toBe("equity");
    expect(config.exchange).toBe("NASDAQ");
    expect(config.providerSymbol).toBe("AAPL");
    expect(config.currency).toBe("USD");
  });

  it("infers currencies for indian symbols", () => {
    expect(inferCurrency("RELIANCE.NS")).toBe("INR");
    expect(inferCurrency("TCS.BO")).toBe("INR");
    expect(inferCurrency("^INDIAVIX")).toBe("INR");
    expect(inferCurrency("AAPL")).toBe("USD");
    expect(inferAssetType("RELIANCE.NS")).toBe("equity");
  });

  it.each(["SCHF", "EURN"])("does not read a currency code inside the US ticker %s", (symbol) => {
    expect(inferCurrency(symbol)).toBe("USD");
  });

  it("reads the currency a crypto pair is quoted in", () => {
    expect(inferCurrency("BTC-EUR")).toBe("EUR");
    expect(inferCurrency("BTC-USD")).toBe("USD");
  });

  it("treats a BSE listing as Indian, not as a US stock", () => {
    expect(createSymbolConfig("SBIN.BO")).toMatchObject({ exchange: "BSE", currency: "INR", providerSymbol: undefined });
    expect(getPeerConfigs("SBIN.BO")).toEqual(getPeerConfigs("SBIN.NS"));
  });

  it("returns launch peer sets for live comparison tables", () => {
    const usPeers = getPeerConfigs("AAPL");
    const indiaPeers = getPeerConfigs("RELIANCE.NS");

    expect(usPeers.map((peer) => peer.symbol)).toContain("MSFT");
    expect(indiaPeers.map((peer) => peer.symbol)).toContain("INFY.NS");
  });
});

describe("direct-symbol quote currency contracts", () => {
  it.each([
    ["USDINR=X", "INR", "USD/INR"],
    ["EURUSD=X", "USD", "EUR/USD"],
    ["GBPUSD=X", "USD", "GBP/USD"],
    ["USDJPY=X", "JPY", "USD/JPY"],
    ["EURINR=X", "INR", "EUR/INR"],
    ["GBPINR=X", "INR", "GBP/INR"],
    ["USDCHF=X", "CHF", "USD/CHF"],
  ])("preserves canonical metadata for %s instead of guessing from its base currency", (symbol, currency, providerSymbol) => {
    expect(createSymbolConfig(symbol)).toMatchObject({ currency, providerSymbol, assetType: "forex", exchange: "FX" });
    expect(inferCurrency(symbol)).toBe(currency);
  });

  it("uses quote denominations for generic pairs and Yahoo USD-base shorthand", () => {
    expect(createSymbolConfig("NZDCAD=X").currency).toBe("CAD");
    expect(createSymbolConfig("JPY=X").currency).toBe("JPY");
  });

  it("retains configured index metadata, explicit overrides and ordinary equity behavior", () => {
    expect(createSymbolConfig("^FTSE")).toMatchObject({ currency: "GBP", assetType: "index" });
    expect(createSymbolConfig("USDINR=X", { name: "Conversion rate" })).toMatchObject({ currency: "INR", name: "Conversion rate" });
    expect(createSymbolConfig("TCS.NS")).toMatchObject({ currency: "INR", exchange: "NSE" });
    expect(createSymbolConfig("UNCONFIGURED")).toMatchObject({ currency: "USD", exchange: "NASDAQ", providerSymbol: "UNCONFIGURED" });
  });
});
