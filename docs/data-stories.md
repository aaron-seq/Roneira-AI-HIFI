# How market and portfolio insights are calculated

The insight cards on the Market Overview and Portfolio pages come from fixed
rules, not from a model. The rules are in
[`stories.ts`](../src/lib/insights/stories.ts) and
[`summary.ts`](../src/lib/portfolio/summary.ts), each with tests beside it.

## Market

- The cards cover the configured India, US and Europe indices. Volatility, yield
  and currency indicators are left out.
- An index counts as unchanged only when the provider reports a change of zero. An
  index without a comparison is left out of the higher, lower and unchanged counts.
- The indices overlap and may describe different sessions, so the counts say
  nothing about the whole market or why prices moved.
- Provider times and exchange session dates are shown separately. The time you
  loaded the page is not the age of a quote.

## Portfolio

- Totals cover the holdings that have a usable price and can be converted to your
  base currency. Every other holding is listed with the reason it was left out: no
  quote, a quote in the wrong currency, no exchange rate, or invalid numbers.
- A holding without a quote is never valued at its purchase price.
- Value and cost of foreign holdings are both converted at the latest USD/INR quote.
  Past currency gains and losses are not shown.
- Profit and loss is unrealized. It leaves out fees, taxes, dividends and completed
  trades. The percentage is blank when the cost is zero.
- Position and sector weights are shares of the priced holdings, not of the whole
  portfolio.
- The total session change appears only when every included holding has one.
