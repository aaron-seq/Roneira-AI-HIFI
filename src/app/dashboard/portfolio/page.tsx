"use client";

import { useDeferredValue, useState } from "react";
import { motion } from "framer-motion";
import {
  AlertTriangle,
  BarChart3,
  DollarSign,
  Edit2,
  PieChart,
  Plus,
  Search,
  Trash2,
  TrendingDown,
  TrendingUp,
  X,
} from "lucide-react";
import { CardGridSkeleton, TableSkeleton } from "@/components/ui/Skeletons";
import { Dialog } from "@/components/ui/Dialog";
import { InsightsStories } from "@/components/insights/InsightsStories";
import { PortfolioHistory } from "@/components/portfolio/PortfolioHistory";
import { usePortfolio } from "@/lib/hooks/use-portfolio";
import { requestErrorCopy } from "@/lib/client/fetch-json";
import { useStockSearch } from "@/lib/hooks/use-prediction";
import { buildPortfolioStories } from "@/lib/insights/stories";
import { exchangeLabel } from "@/lib/market/constants";
import { cn, formatCurrency, formatPercent, getPriceColor } from "@/lib/utils";

// The schema's CHECK constraint allows exactly these; a free-text field let
// "nse" through to a raw database error.
const EXCHANGES = ["NSE", "BSE", "NASDAQ", "NYSE"] as const;

type FormState = {
  id?: string;
  ticker: string;
  company_name: string;
  exchange: string;
  quantity: string;
  avg_buy_price: string;
  buy_date: string;
  sector: string;
};

const fieldStyle = {
  background: "var(--color-surface)",
  border: "1px solid var(--color-border)",
  color: "var(--color-text-primary)",
};

const sectorColors = [
  "#3498DB",
  "#2ECC71",
  "#C8922F",
  "#F39C12",
  "#E74C3C",
  "#1ABC9C",
  "#F1C40F",
];

const containerVariants = {
  hidden: { opacity: 0 },
  visible: { opacity: 1, transition: { staggerChildren: 0.06 } },
};

const itemVariants = {
  hidden: { opacity: 0, y: 12 },
  visible: {
    opacity: 1,
    y: 0,
    transition: { duration: 0.3, ease: [0.16, 1, 0.3, 1] },
  },
};

function emptyFormState(): FormState {
  return {
    ticker: "",
    company_name: "",
    exchange: "NASDAQ",
    quantity: "",
    avg_buy_price: "",
    buy_date: "",
    sector: "",
  };
}

export default function PortfolioPage() {
  const portfolio = usePortfolio();
  const [showModal, setShowModal] = useState(false);
  const [formState, setFormState] = useState<FormState>(emptyFormState());
  const [search, setSearch] = useState("");
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const deferredSearch = useDeferredValue(search);
  const searchQuery = useStockSearch(deferredSearch);
  const searchFailure = requestErrorCopy(searchQuery.error, "Stock search is unavailable.");

  const summary = portfolio.summary;
  const base = summary.base;
  const money = (value: number) => formatCurrency(value, base, { compact: true });
  const topSector = summary.sectors[0];
  const valuationAvailable = summary.rows.length === 0 || summary.rows.some((row) =>
    row.weight !== null && Number.isFinite(row.weight) && row.currentValue !== null && row.currentValue > 0
  );
  const insights = buildPortfolioStories({ summary, quotes: portfolio.quotes ?? [] });
  const exclusionLabels = {
    "no-quote": "no usable quote",
    "quote-currency-mismatch": "priced in a different currency from its exchange; check the ticker and exchange",
    "no-fx-rate": "no usable USD/INR rate",
    "invalid-holding": "invalid holding quantity or cost",
    "invalid-value": "invalid calculated value",
  };

  function openAddModal() {
    setFormState(emptyFormState());
    setSearch("");
    setFormError(null);
    setShowModal(true);
  }

  function openEditModal(row: (typeof summary.rows)[number]["holding"]) {
    setFormState({
      id: row.id,
      ticker: row.ticker,
      company_name: row.company_name,
      exchange: row.exchange,
      quantity: String(row.quantity),
      avg_buy_price: String(row.avg_buy_price),
      buy_date: row.buy_date || "",
      sector: row.sector || "",
    });
    setSearch(row.ticker);
    setFormError(null);
    setShowModal(true);
  }

  async function handleSubmit() {
    if (submitting) return;
    setFormError(null);
    const quantity = Number(formState.quantity);
    const price = Number(formState.avg_buy_price);
    if (!formState.ticker.trim() || !formState.company_name.trim() || !Number.isFinite(quantity)
      || quantity <= 0 || !Number.isFinite(price) || price < 0) {
      setFormError("Enter a ticker, company name, quantity above zero, and a non-negative buy price.");
      return;
    }
    setSubmitting(true);
    try {
      await portfolio.upsertMutation.mutateAsync({
        id: formState.id,
        ticker: formState.ticker.trim(),
        company_name: formState.company_name.trim(),
        exchange: formState.exchange,
        quantity,
        avg_buy_price: price,
        buy_date: formState.buy_date || null,
        sector: formState.sector || null,
        tags: [],
      });
      setShowModal(false);
      setFormState(emptyFormState());
      setSearch("");
    } catch (error) {
      setFormError(
        error instanceof Error ? error.message : "Could not save this holding."
      );
    } finally {
      setSubmitting(false);
    }
  }

  async function handleRemoveHolding(id: string, ticker: string) {
    if (!window.confirm(`Remove ${ticker} from your portfolio?`)) return;
    setActionError(null);
    try {
      await portfolio.removeMutation.mutateAsync(id);
    } catch {
      setActionError("Could not remove this holding. Your portfolio has not been changed. Please try again.");
    }
  }

  return (
    <div className="mx-auto max-w-7xl">
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold" style={{ color: "var(--color-text-primary)" }}>
            Portfolio
          </h1>
          <p className="mt-1 text-sm" style={{ color: "var(--color-text-muted)" }}>
            {summary.rows.length} recorded holdings · {summary.sectors.length} priced sectors
            {summary.usdInr && summary.rows.some((row) => row.currency !== base)
              ? ` · USD/INR: ${formatCurrency(summary.usdInr, "INR")} per USD`
              : ""}
          </p>
        </div>
        <button
          onClick={openAddModal}
          className="flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-semibold transition-all hover:brightness-110"
          style={{ background: "linear-gradient(135deg, #2ECC71, #27AE60)", color: "#07110C" }}
        >
          <Plus className="h-4 w-4" />
          Add Holding
        </button>
      </div>

      {!portfolio.isError && <InsightsStories title="Portfolio insights" insights={insights}
        state={portfolio.isLoading || portfolio.quotesLoading ? "loading" : portfolio.quotesError ? "error" : "ready"}
        onRetry={() => { void portfolio.refetchQuotes(); }} isRetrying={portfolio.quotesFetching}
        errorMessage="Holding prices could not be refreshed. Retry quotes to update valuation. You can still edit your holdings." />}

      {portfolio.isLoading ? (
        <div className="space-y-6" role="status" aria-label="Loading portfolio" aria-busy="true">
          <CardGridSkeleton count={4} />
          <TableSkeleton rows={6} columns={9} />
        </div>
      ) : portfolio.isError ? (
        <div className="card p-6" role="alert">
          <p style={{ color: "var(--color-text-muted)" }}>
            Your portfolio could not be loaded. Check your connection and try again.
          </p>
          <button onClick={() => portfolio.refetch()} className="mt-3 rounded-lg border px-3 py-2 text-sm" disabled={portfolio.isFetching}>
            {portfolio.isFetching ? "Retrying..." : "Retry portfolio"}
          </button>
        </div>
      ) : (
        <>
          <motion.div
            variants={containerVariants}
            initial={false}
            animate="visible"
            className="mb-6 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4"
          >
            <motion.div variants={itemVariants} className="card p-5">
              <div className="mb-2 flex items-center gap-2">
                <DollarSign className="h-4 w-4" style={{ color: "var(--color-info)" }} />
                <p className="text-xs font-medium" style={{ color: "var(--color-text-muted)" }}>
                  Total Value
                </p>
              </div>
              <p className="font-mono text-2xl font-bold" data-financial style={{ color: "var(--color-text-primary)" }}>
                {valuationAvailable ? money(summary.current) : "—"}
              </p>
              <p className="mt-1 text-xs" style={{ color: "var(--color-text-faint)" }}>
                Invested: {valuationAvailable ? money(summary.invested) : "—"} · Priced, convertible book
              </p>
            </motion.div>

            <motion.div variants={itemVariants} className="card p-5">
              <div className="mb-2 flex items-center gap-2">
                {!valuationAvailable ? <BarChart3 className="h-4 w-4" style={{ color: "var(--color-text-muted)" }} /> : summary.pnl >= 0 ? (
                  <TrendingUp className="h-4 w-4 text-profit" />
                ) : (
                  <TrendingDown className="h-4 w-4 text-loss" />
                )}
                <p className="text-xs font-medium" style={{ color: "var(--color-text-muted)" }}>
                  Unrealized P&amp;L
                </p>
              </div>
              <p className={cn("font-mono text-2xl font-bold", valuationAvailable ? getPriceColor(summary.pnl) : "")} data-financial style={!valuationAvailable ? { color: "var(--color-text-muted)" } : undefined}>
                {valuationAvailable ? `${summary.pnl >= 0 ? "+" : ""}${money(summary.pnl)}` : "—"}
              </p>
              <p className={cn("mt-1 font-mono text-xs font-medium", valuationAvailable && summary.pnlPercent !== null ? getPriceColor(summary.pnlPercent) : "")} data-financial style={!valuationAvailable || summary.pnlPercent === null ? { color: "var(--color-text-muted)" } : undefined}>
                {valuationAvailable && summary.pnlPercent !== null ? formatPercent(summary.pnlPercent) : "—"}
              </p>
              <p className="mt-1 text-xs" style={{ color: "var(--color-text-faint)" }}>Current holdings; excludes realized gains and fees</p>
            </motion.div>

            <motion.div variants={itemVariants} className="card p-5">
              <div className="mb-2 flex items-center gap-2">
                <BarChart3 className="h-4 w-4" style={{ color: "var(--color-warning)" }} />
                <p className="text-xs font-medium" style={{ color: "var(--color-text-muted)" }}>
                  Quoted Session Change
                </p>
              </div>
              <p className={cn("font-mono text-2xl font-bold", summary.dayChangeAvailable ? getPriceColor(summary.dayChange) : "")} data-financial style={!summary.dayChangeAvailable ? { color: "var(--color-text-muted)" } : undefined}>
                {summary.dayChangeAvailable ? `${summary.dayChange >= 0 ? "+" : ""}${money(summary.dayChange)}` : "—"}
              </p>
              <p className={cn("mt-1 font-mono text-xs font-medium", summary.dayChangeAvailable && summary.dayChangePercent !== null ? getPriceColor(summary.dayChangePercent) : "")} data-financial style={!summary.dayChangeAvailable || summary.dayChangePercent === null ? { color: "var(--color-text-muted)" } : undefined}>
                {summary.dayChangeAvailable && summary.dayChangePercent !== null ? formatPercent(summary.dayChangePercent) : "—"}
              </p>
              <p className="mt-1 text-xs" style={{ color: "var(--color-text-faint)" }}>Provider previous closes; sessions may differ</p>
            </motion.div>

            <motion.div variants={itemVariants} className="card p-5">
              <div className="mb-2 flex items-center gap-2">
                <PieChart className="h-4 w-4" style={{ color: "var(--color-teal)" }} />
                <p className="text-xs font-medium" style={{ color: "var(--color-text-muted)" }}>
                  Concentration
                </p>
              </div>
              <p className="font-mono text-2xl font-bold" data-financial style={{ color: "var(--color-text-primary)" }}>
                {summary.largestPosition ? `${(summary.largestPosition.weight * 100).toFixed(1)}%` : "—"}
              </p>
              <p className="mt-1 text-xs" style={{ color: "var(--color-text-faint)" }}>
                {summary.largestPosition
                  ? `in ${summary.largestPosition.ticker.replace(".NS", "")} · Priced book`
                  : "No priced holdings"}
                {topSector ? ` · ${topSector.sector} ${(topSector.weight * 100).toFixed(0)}%` : ""}
              </p>
            </motion.div>
          </motion.div>

          <PortfolioHistory defaultCurrency={base} />

          {summary.excluded.length > 0 && (
            <div
              role="status"
              className="mb-6 flex items-start gap-2 rounded-lg border px-4 py-3 text-xs"
              style={{ borderColor: "var(--color-warning)", color: "var(--color-text-muted)" }}
            >
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" style={{ color: "var(--color-warning)" }} />
              <p>
                Left out of the totals:{" "}
                {summary.excluded
                  .map(({ ticker, reason }) => `${ticker} (${exclusionLabels[reason]})`)
                  .join(", ")}
                . Their rows still show what is known.
              </p>
            </div>
          )}

          <div className="card mb-6 p-5">
            <h3 className="mb-3 text-sm font-semibold" style={{ color: "var(--color-text-primary)" }}>
              Sector Allocation
            </h3>
            <p className="mb-3 text-xs" style={{ color: "var(--color-text-muted)" }}>Weights use marked values in the priced, convertible book.</p>
            <div className="flex h-4 w-full overflow-hidden rounded-full" style={{ background: "var(--color-surface-offset)" }}>
              {summary.sectors.map(({ sector, weight }, index) => (
                <div
                  key={sector}
                  className="h-full transition-all duration-500 motion-reduce:transition-none"
                  style={{
                    width: `${weight * 100}%`,
                    background: sectorColors[index % sectorColors.length],
                    opacity: 0.85,
                  }}
                  title={`${sector}: ${(weight * 100).toFixed(1)}%`}
                />
              ))}
            </div>
            <div className="mt-3 flex flex-wrap gap-4">
              {summary.sectors.map(({ sector, weight }, index) => (
                <div key={sector} className="flex items-center gap-2">
                  <span className="h-2.5 w-2.5 rounded-sm" style={{ background: sectorColors[index % sectorColors.length] }} />
                  <span className="text-xs" style={{ color: "var(--color-text-muted)" }}>
                    {sector} ({(weight * 100).toFixed(1)}%)
                  </span>
                </div>
              ))}
            </div>
          </div>

          <div className="card overflow-hidden">
            <div className="overflow-x-auto" role="region" aria-label="Portfolio holdings, scroll horizontally for all columns" tabIndex={0}>
              <table className="w-full text-sm" aria-label="Portfolio holdings">
                <thead>
                  <tr style={{ borderBottom: "1px solid var(--color-divider)", background: "var(--color-surface-2)" }}>
                    <th className="px-4 py-3 text-left text-xs font-medium" style={{ color: "var(--color-text-faint)" }}>Stock</th>
                    <th className="px-4 py-3 text-right text-xs font-medium" style={{ color: "var(--color-text-faint)" }}>Qty</th>
                    <th className="px-4 py-3 text-right text-xs font-medium" style={{ color: "var(--color-text-faint)" }}>Avg Buy</th>
                    <th className="px-4 py-3 text-right text-xs font-medium" style={{ color: "var(--color-text-faint)" }}>LTP</th>
                    <th className="px-4 py-3 text-right text-xs font-medium" style={{ color: "var(--color-text-faint)" }}>Invested</th>
                    <th className="px-4 py-3 text-right text-xs font-medium" style={{ color: "var(--color-text-faint)" }}>Current</th>
                    <th className="px-4 py-3 text-right text-xs font-medium" style={{ color: "var(--color-text-faint)" }}>P&amp;L</th>
                    <th className="px-4 py-3 text-right text-xs font-medium" style={{ color: "var(--color-text-faint)" }}>P&amp;L %</th>
                    <th className="px-4 py-3 text-right text-xs font-medium" style={{ color: "var(--color-text-faint)" }}>Session</th>
                    <th className="px-4 py-3 text-center text-xs font-medium" style={{ color: "var(--color-text-faint)" }}>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {summary.rows.map((row) => {
                    const { holding, currency } = row;
                    const native = (value: number) => formatCurrency(value, currency);
                    const nativeCompact = (value: number) => formatCurrency(value, currency, { compact: true });
                    const missing = (
                      <span title="Value unavailable" aria-label="Value unavailable" style={{ color: "var(--color-text-faint)" }}>
                        —
                      </span>
                    );
                    return (
                    <tr key={holding.id} className="transition-colors hover:bg-white/[0.02]" style={{ borderBottom: "1px solid var(--color-divider)" }}>
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-3">
                          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[10px] font-bold" style={{ background: "var(--color-surface-offset)", color: "var(--color-text-muted)" }}>
                            {holding.ticker.substring(0, 2)}
                          </div>
                          <div>
                            <p className="ticker text-xs">{holding.ticker.replace(".NS", "")}</p>
                            <p className="text-[10px]" style={{ color: "var(--color-text-faint)" }}>
                              {holding.company_name}
                              {row.weight !== null ? ` · ${(row.weight * 100).toFixed(1)}% of priced book` : ""}
                            </p>
                          </div>
                        </div>
                      </td>
                      <td className="px-4 py-3 text-right font-mono text-xs" data-financial style={{ color: "var(--color-text-primary)" }}>
                        {Number.isFinite(holding.quantity) && holding.quantity > 0 ? holding.quantity : missing}
                      </td>
                      <td className="px-4 py-3 text-right font-mono text-xs" data-financial style={{ color: "var(--color-text-muted)" }}>
                        {Number.isFinite(holding.avg_buy_price) && holding.avg_buy_price >= 0 ? native(holding.avg_buy_price) : missing}
                      </td>
                      <td className="px-4 py-3 text-right font-mono text-xs font-medium" data-financial style={{ color: "var(--color-text-primary)" }}>
                        {row.price !== null ? native(row.price) : missing}
                      </td>
                      <td className="px-4 py-3 text-right font-mono text-xs" data-financial style={{ color: "var(--color-text-muted)" }}>
                        {row.investedValue !== null ? nativeCompact(row.investedValue) : missing}
                      </td>
                      <td className="px-4 py-3 text-right font-mono text-xs" data-financial style={{ color: "var(--color-text-primary)" }}>
                        {row.currentValue !== null ? nativeCompact(row.currentValue) : missing}
                      </td>
                      <td className={cn("whitespace-nowrap px-4 py-3 text-right font-mono text-xs font-semibold", row.pnl !== null ? getPriceColor(row.pnl) : "")} data-financial>
                        {row.pnl !== null ? `${row.pnl >= 0 ? "+" : ""}${nativeCompact(row.pnl)}` : missing}
                      </td>
                      <td className="px-4 py-3 text-right">
                        {row.pnlPercent !== null ? (
                          <span className={cn("inline-block rounded px-2 py-0.5 font-mono text-[10px] font-bold", row.pnlPercent >= 0 ? "bg-profit-subtle text-profit" : "bg-loss-subtle text-loss")} data-financial>
                            {formatPercent(row.pnlPercent)}
                          </span>
                        ) : (
                          missing
                        )}
                      </td>
                      <td className={cn("px-4 py-3 text-right font-mono text-xs", row.dayChangePercent !== null ? getPriceColor(row.dayChangePercent) : "")} data-financial>
                        {row.dayChangePercent !== null ? formatPercent(row.dayChangePercent) : missing}
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex items-center justify-center gap-1">
                          <button
                            onClick={() => openEditModal(holding)}
                            aria-label={`Edit ${holding.ticker}`}
                            title="Edit"
                            className="rounded p-1.5 transition-colors hover:bg-white/5"
                          >
                            <Edit2 className="h-3.5 w-3.5" style={{ color: "var(--color-text-faint)" }} />
                          </button>
                          <button
                            onClick={() => handleRemoveHolding(holding.id, holding.ticker)}
                            disabled={portfolio.removeMutation.isPending}
                            aria-label={`Remove ${holding.ticker}`}
                            title="Remove"
                            className="rounded p-1.5 transition-colors hover:bg-white/5"
                          >
                            <Trash2 className="h-3.5 w-3.5" style={{ color: "var(--color-text-faint)" }} />
                          </button>
                        </div>
                      </td>
                    </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {summary.rows.length === 0 && (
              <div className="p-8 text-center">
                <p style={{ color: "var(--color-text-muted)" }}>
                  Add your first holding to unlock sector allocation and live P&amp;L tracking.
                </p>
              </div>
            )}
          </div>
        </>
      )}

      {actionError && <p role="alert" className="mt-4 rounded-lg border border-red-500 px-4 py-3 text-sm">{actionError}</p>}
      <Dialog open={showModal} onClose={() => setShowModal(false)} labelledBy="holding-dialog-title" className="max-w-xl" dismissible={!submitting}>
            <form onSubmit={(event) => { event.preventDefault(); void handleSubmit(); }} aria-busy={submitting}>
              <div className="mb-4 flex items-center justify-between">
                <h3 id="holding-dialog-title" className="text-lg font-semibold" style={{ color: "var(--color-text-primary)" }}>
                  {formState.id ? "Edit Holding" : "Add Holding"}
                </h3>
                <button type="button" disabled={submitting} onClick={() => setShowModal(false)} aria-label="Close holding editor" className="rounded-lg p-1.5 transition-colors hover:bg-white/5">
                  <X className="h-4 w-4" style={{ color: "var(--color-text-muted)" }} />
                </button>
              </div>

              <div className="relative mb-4">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2" style={{ color: "var(--color-text-faint)" }} />
                <input
                  type="text"
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                  aria-label="Search for a stock"
                  data-dialog-autofocus
                  disabled={submitting}
                  placeholder="Search AAPL, RELIANCE..."
                  className="w-full rounded-lg py-3 pl-10 pr-4 text-sm outline-none"
                  style={{
                    background: "var(--color-surface)",
                    border: "1px solid var(--color-border)",
                    color: "var(--color-text-primary)",
                  }}
                />
              </div>

              {search.trim() && searchQuery.isLoading && <p role="status" className="mb-4 text-xs">Searching stocks...</p>}
              {searchQuery.isError && search.trim() && <p role="alert" className="mb-4 text-xs">
                {searchFailure.message} You can enter the holding details below{searchFailure.retry && <> or <button type="button" onClick={() => searchQuery.refetch()} className="underline">retry search</button></>}.
              </p>}
              {search.trim() && searchQuery.data?.results.length === 0 && !searchQuery.isLoading && !searchQuery.isError && <p role="status" className="mb-4 text-xs">No stocks match this search. You can enter the holding details below.</p>}

              {searchQuery.data?.results.length ? (
                <div className="mb-4 max-h-40 overflow-y-auto rounded-lg border" style={{ borderColor: "var(--color-border)" }}>
                  {searchQuery.data.results.slice(0, 5).map((result) => (
                    <button
                      type="button"
                      disabled={submitting}
                      key={result.symbol}
                      onClick={() => {
                        setFormState((current) => ({
                          ...current,
                          ticker: result.symbol,
                          company_name: result.name,
                          exchange: result.exchange,
                        }));
                        setSearch(result.symbol);
                      }}
                      className="flex w-full items-center justify-between px-4 py-3 text-left transition-colors hover:bg-white/5"
                    >
                      <div>
                        <p className="ticker text-xs">{result.symbol}</p>
                        <p className="text-[11px]" style={{ color: "var(--color-text-muted)" }}>
                          {result.name}
                        </p>
                      </div>
                      <span className="text-[10px]" style={{ color: "var(--color-text-faint)" }}>
                        {exchangeLabel(result.exchange)}
                      </span>
                    </button>
                  ))}
                </div>
              ) : null}

              <fieldset disabled={submitting} className="grid grid-cols-1 gap-4 md:grid-cols-2">
                <div>
                  <label htmlFor="holding-ticker" className="mb-1 block text-xs font-medium" style={{ color: "var(--color-text-muted)" }}>Ticker</label>
                  <input
                    id="holding-ticker"
                    required
                    value={formState.ticker}
                    onChange={(event) => setFormState((current) => ({ ...current, ticker: event.target.value.toUpperCase() }))}
                    placeholder="e.g. TCS.NS or AAPL"
                    className="w-full rounded-lg px-4 py-3 text-sm outline-none"
                    style={fieldStyle}
                  />
                </div>
                <div>
                  <label htmlFor="holding-company_name" className="mb-1 block text-xs font-medium" style={{ color: "var(--color-text-muted)" }}>Company name</label>
                  <input
                    id="holding-company_name"
                    required
                    value={formState.company_name}
                    onChange={(event) => setFormState((current) => ({ ...current, company_name: event.target.value }))}
                    className="w-full rounded-lg px-4 py-3 text-sm outline-none"
                    style={fieldStyle}
                  />
                </div>
                <div>
                  <label htmlFor="holding-exchange" className="mb-1 block text-xs font-medium" style={{ color: "var(--color-text-muted)" }}>Exchange</label>
                  <select
                    id="holding-exchange"
                    value={formState.exchange}
                    onChange={(event) => setFormState((current) => ({ ...current, exchange: event.target.value }))}
                    className="w-full rounded-lg px-4 py-3 text-sm outline-none"
                    style={fieldStyle}
                  >
                    {EXCHANGES.map((exchange) => (
                      <option key={exchange} value={exchange}>
                        {exchange}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label htmlFor="holding-sector" className="mb-1 block text-xs font-medium" style={{ color: "var(--color-text-muted)" }}>Sector (optional)</label>
                  <input
                    id="holding-sector"
                    value={formState.sector}
                    onChange={(event) => setFormState((current) => ({ ...current, sector: event.target.value }))}
                    placeholder="e.g. Banking"
                    className="w-full rounded-lg px-4 py-3 text-sm outline-none"
                    style={fieldStyle}
                  />
                </div>
                <div>
                  <label htmlFor="holding-quantity" className="mb-1 block text-xs font-medium" style={{ color: "var(--color-text-muted)" }}>Quantity</label>
                  <input
                    id="holding-quantity"
                    required
                    type="number"
                    min="0"
                    step="any"
                    inputMode="decimal"
                    value={formState.quantity}
                    onChange={(event) => setFormState((current) => ({ ...current, quantity: event.target.value }))}
                    className="w-full rounded-lg px-4 py-3 text-sm outline-none"
                    style={fieldStyle}
                  />
                </div>
                <div>
                  <label htmlFor="holding-avg_buy_price" className="mb-1 block text-xs font-medium" style={{ color: "var(--color-text-muted)" }}>Average buy price</label>
                  <input
                    id="holding-avg_buy_price"
                    required
                    type="number"
                    min="0"
                    step="any"
                    inputMode="decimal"
                    value={formState.avg_buy_price}
                    onChange={(event) => setFormState((current) => ({ ...current, avg_buy_price: event.target.value }))}
                    className="w-full rounded-lg px-4 py-3 text-sm outline-none"
                    style={fieldStyle}
                  />
                </div>
                <div>
                  <label htmlFor="holding-buy_date" className="mb-1 block text-xs font-medium" style={{ color: "var(--color-text-muted)" }}>Buy date (optional)</label>
                  <input
                    id="holding-buy_date"
                    type="date"
                    value={formState.buy_date}
                    onChange={(event) => setFormState((current) => ({ ...current, buy_date: event.target.value }))}
                    className="w-full rounded-lg px-4 py-3 text-sm outline-none"
                    style={fieldStyle}
                  />
                </div>
              </fieldset>

              {formError && (
                <p
                  role="alert"
                  className="mt-4 rounded-lg border px-3 py-2 text-xs"
                  style={{ borderColor: "#E74C3C", color: "#E74C3C" }}
                >
                  {formError}
                </p>
              )}

              <div className="mt-5 flex gap-2">
                <button
                  type="submit"
                  disabled={
                    submitting ||
                    !formState.ticker ||
                    !formState.company_name ||
                    !formState.exchange ||
                    !formState.quantity ||
                    !formState.avg_buy_price
                  }
                  className="flex-1 rounded-lg py-2.5 text-sm font-semibold text-white disabled:opacity-50"
                  style={{ background: "linear-gradient(135deg, #2ECC71, #27AE60)", color: "#07120C" }}
                >
                  {submitting ? "Saving..." : formState.id ? "Save Changes" : "Add Holding"}
                </button>
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => setShowModal(false)}
                  className="rounded-lg px-4 py-2.5 text-sm font-medium transition-colors hover:bg-white/5"
                  style={{ color: "var(--color-text-muted)" }}
                >
                  Cancel
                </button>
              </div>
            </form>
      </Dialog>
    </div>
  );
}
