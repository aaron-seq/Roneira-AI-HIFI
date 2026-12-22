"use client";

import { useState } from "react";
import { formatDistanceToNow } from "date-fns";
import { motion, AnimatePresence } from "framer-motion";
import {
  Clock,
  ExternalLink,
  Globe,
  MapPin,
  Minus,
  Newspaper,
  RefreshCw,
  Search,
  TrendingDown,
  TrendingUp,
} from "lucide-react";
import { NewsSkeleton } from "@/components/ui/Skeletons";
import { NewsStockChart } from "@/components/news/NewsStockChart";
import { requestErrorCopy } from "@/lib/client/fetch-json";
import { useNewsFeed } from "@/lib/hooks/use-news-feed";
import { MAX_NEWS_QUERY_LENGTH, matchKnownStock } from "@/lib/news/classify";

function getSentimentStyle(sentiment: "positive" | "negative" | "neutral") {
  switch (sentiment) {
    case "positive":
      return {
        icon: TrendingUp,
        color: "var(--color-profit)",
        bg: "rgba(46,204,113,0.1)",
        label: "Positive",
      };
    case "negative":
      return {
        icon: TrendingDown,
        color: "var(--color-loss)",
        bg: "rgba(231,76,60,0.1)",
        label: "Negative",
      };
    default:
      return {
        icon: Minus,
        color: "var(--color-warning)",
        bg: "rgba(243,156,18,0.1)",
        label: "Neutral",
      };
  }
}

const tabs = [
  { id: "global", label: "Global", icon: Globe },
  { id: "india", label: "India", icon: MapPin },
] as const;

export default function NewsPage() {
  const [activeTab, setActiveTab] = useState<"global" | "india">("global");
  const [searchQuery, setSearchQuery] = useState("");
  const [appliedSearch, setAppliedSearch] = useState("");
  const newsQuery = useNewsFeed(activeTab, appliedSearch);
  const failure = requestErrorCopy(newsQuery.error, "Live news is temporarily unavailable.");
  function clearSearch() { setSearchQuery(""); setAppliedSearch(""); }

  return (
    <div className="mx-auto max-w-5xl">
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold" style={{ color: "var(--color-text-primary)" }}>
            News Feed
          </h1>
          <p className="mt-1 text-sm" style={{ color: "var(--color-text-muted)" }}>
            Market headlines, tagged positive, negative or neutral by keyword rules
          </p>
        </div>
        <button
          onClick={() => newsQuery.refetch()}
          disabled={newsQuery.isFetching}
          className="flex items-center gap-2 rounded-lg px-3 py-2 text-sm transition-colors hover:bg-white/5"
          style={{ color: "var(--color-text-muted)" }}
        >
          <RefreshCw className="h-4 w-4" /> {newsQuery.isFetching ? "Refreshing..." : "Refresh"}
        </button>
      </div>

      <div className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div role="group" aria-label="News market" className="flex items-center gap-1 rounded-lg p-1" style={{ background: "var(--color-surface)" }}>
          {tabs.map((tab) => (
            <button
              key={tab.id}
              onClick={() => setActiveTab(tab.id)}
              aria-pressed={activeTab === tab.id}
              className="flex items-center gap-1.5 rounded-md px-4 py-2 text-xs font-medium transition-colors"
              style={{
                background: activeTab === tab.id ? "var(--color-surface-offset)" : "transparent",
                color:
                  activeTab === tab.id
                    ? "var(--color-text-primary)"
                    : "var(--color-text-faint)",
              }}
            >
              <tab.icon className="h-3.5 w-3.5" />
              {tab.label}
            </button>
          ))}
        </div>
        <form role="search" onSubmit={(event) => { event.preventDefault(); setAppliedSearch(searchQuery.trim()); }} className="flex items-center gap-2">
        <div className="relative min-w-0 flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2" style={{ color: "var(--color-text-faint)" }} />
          <input
            type="text"
            aria-label="Search market news"
            maxLength={MAX_NEWS_QUERY_LENGTH}
            value={searchQuery}
            onChange={(event) => setSearchQuery(event.target.value)}
            placeholder="Search news..."
            className="w-full rounded-lg py-2 pl-10 pr-4 text-sm outline-none sm:w-56"
            style={{
              background: "var(--color-surface)",
              border: "1px solid var(--color-border)",
              color: "var(--color-text-primary)",
            }}
          />
        </div>
        <button type="submit" className="rounded-lg border px-3 py-2 text-sm">Search</button>
        </form>
      </div>
      {appliedSearch && <div className="mb-4 flex flex-wrap items-center gap-2 text-sm">
        <p>Results for &ldquo;{appliedSearch}&rdquo;</p>
        <button onClick={clearSearch} className="rounded-lg px-2 py-1 underline">Clear search</button>
      </div>}

      {newsQuery.isLoading ? (
        <div role="status" aria-label="Loading market headlines" aria-busy="true"><NewsSkeleton /></div>
      ) : newsQuery.isError ? (
        <div className="card flex flex-col items-center px-4 py-16" role="alert">
          <Newspaper className="mb-3 h-10 w-10" style={{ color: "var(--color-text-faint)" }} />
          <p className="text-sm" style={{ color: "var(--color-text-muted)" }}>
            {failure.message}
          </p>
          {failure.retry && <button onClick={() => newsQuery.refetch()} disabled={newsQuery.isFetching} className="mt-3 rounded-lg border px-3 py-2 text-sm">Retry news</button>}
        </div>
      ) : (
        <div className="space-y-4">
          <AnimatePresence mode="popLayout">
            {newsQuery.data?.articles.map((article, index) => {
              const sentiment = getSentimentStyle(article.sentiment);
              const SentimentIcon = sentiment.icon;
              const published = new Date(article.publishedAt);
              const publishedLabel = Number.isFinite(published.getTime())
                ? formatDistanceToNow(published, { addSuffix: true }) : "Publication time unavailable";
              // Deliberately not article.relatedTickers here -- that's a
              // loose regex match (matches "FCC", a regulator, as if it were
              // a ticker) fine for a small text hint but not sturdy enough to
              // hang a "here's the affected stock's chart" claim on.
              const matchedSymbol = matchKnownStock(
                `${article.title} ${article.description}`
              );

              return (
                <motion.article
                  key={article.id}
                  layout
                  initial={{ opacity: 0, y: 12 }}
                  animate={{ opacity: 1, y: 0, transition: { delay: index * 0.05 } }}
                  exit={{ opacity: 0, y: -12 }}
                  whileHover={{ y: -2 }}
                  transition={{ type: "spring", stiffness: 400, damping: 30 }}
                  className="card group p-5"
                >
                  <div className="flex flex-wrap items-start justify-between gap-4">
                    <div className="min-w-0 flex-1">
                      <div className="mb-2 flex flex-wrap items-center gap-3">
                        <span className="text-xs font-semibold" style={{ color: "var(--color-info)" }}>
                          {article.source}
                        </span>
                        <span className="flex items-center gap-1 text-xs" style={{ color: "var(--color-text-faint)" }}>
                          <Clock className="h-3 w-3" />
                          {publishedLabel}
                        </span>
                        <span
                          className="flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-bold"
                          style={{ background: sentiment.bg, color: sentiment.color }}
                        >
                          <SentimentIcon className="h-3 w-3" />
                          {sentiment.label}
                        </span>
                      </div>

                      <h3
                        className="mb-1 text-sm font-semibold leading-snug transition-colors group-hover:underline"
                        style={{ color: "var(--color-text-primary)" }}
                      >
                        {article.title}
                      </h3>

                      <p className="mb-3 line-clamp-2 text-xs leading-relaxed" style={{ color: "var(--color-text-muted)" }}>
                        {article.description}
                      </p>

                      <a
                        href={article.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="flex w-fit items-center gap-1 text-xs underline-offset-2 hover:underline focus-visible:underline"
                        style={{ color: "var(--color-info)" }}
                      >
                        Read more <ExternalLink className="h-3 w-3" />
                      </a>
                    </div>

                    {matchedSymbol && (
                      <div className="shrink-0">
                        <p className="mb-1 text-[9px] font-semibold uppercase tracking-wide" style={{ color: "var(--color-text-faint)" }}>
                          Affects
                        </p>
                        <NewsStockChart symbol={matchedSymbol} />
                      </div>
                    )}
                  </div>
                </motion.article>
              );
            })}
          </AnimatePresence>

          {newsQuery.data?.articles.length === 0 && (
            <div className="card flex flex-col items-center px-4 py-16 text-center" role="status">
              <Newspaper className="mb-3 h-10 w-10" style={{ color: "var(--color-text-faint)" }} />
              <p className="text-sm" style={{ color: "var(--color-text-muted)" }}>
                {appliedSearch
                  ? `No headlines match “${appliedSearch}” in this market. Try another search or clear it.`
                  : "No headlines are available for this market right now. Try refreshing or selecting another market."}
              </p>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
