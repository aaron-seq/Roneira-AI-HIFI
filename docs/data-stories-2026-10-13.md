# Market and portfolio stories — engineering and validation

Calculation contract and dated validation for the market and portfolio stories.
Historical record from 2026-10-13. The stories use existing quote and holding
queries; they add no broker action, database migration or model tuning.

## Findings, decision and data contract

The former market summary counted zero change as higher, included non-index
indicators and called different provider sessions today. Missing comparisons
were collapsed into numeric zero. Portfolio quote errors were hidden, invalid FX
could pollute valuation, and zero cost basis could look like a zero percentage
return. Root cause: aggregation/presentation lacked data-availability contracts.

Five whys: misleading counts used numeric defaults; those defaults collapsed
missing comparisons; quote types lacked availability; independent holdings and
quotes queries hid quote failure; tests did not distinguish unknown from unchanged.

We chose additive `changeAvailable`/`changePercentAvailable` flags, deterministic
builders and a shared accessible section. Zero means an observed flat move only
when availability is known. A single historical bar has no previous-close
comparison. Provider timestamps and exchange session dates remain separate;
page/response receipt time is not quote freshness.

Market stories cover the configured India/US/Europe index sample, excluding
volatility/yield/currency indicators. They report configured quote coverage and
higher/lower/unchanged/unknown comparisons. Overlapping indices and cross-session
quotes do not establish full-market breadth or explain why prices moved.

Portfolio stories describe the priced, convertible book: included holdings,
unrealized profit/loss, largest position and sector exposure. Missing quotes,
unavailable FX, invalid holding inputs and unrepresentable math are excluded
explicitly. Foreign marked value and cost use the same current USD/INR rate;
this is not historical FX-inclusive or realized performance. Fees, taxes and
dividends are excluded. Zero cost basis leaves percentage P&L unavailable.

Valuation remains available when a daily comparison is unknown. Complete
aggregate session change requires a finite, positive comparison baseline for
every included position. Independent review caught a two-position case where
one valid holding masked another's invalid baseline; the fix preserves current
value and allocation while suppressing that aggregate change.

## Architecture and changed files

```mermaid
flowchart LR
    P[Provider quotes] --> N[Numbers plus movement/session availability]
    H[Account-scoped holdings] --> V[Finite valuation and current FX]
    N --> V
    N --> M[Tracked-index story builder]
    V --> B[Priced-book story builder]
    M --> U[Insights with sources and calculations]
    B --> U
    E[Existing query loading/error/refetch] --> U
```

| Files | Purpose |
|---|---|
| `src/lib/insights/stories.ts` and tests | Pure tracked-index and priced-book calculations, coverage/source contracts |
| `InsightsStories.tsx` and tests | Shared headings/cards, loading/error/retry and native methodology details |
| Market overview/portfolio pages and tests | Integrate stories; show unavailable values neutrally and preserve holding editing during quote failure |
| Portfolio summary/tests | Finite FX/input/math, exclusions, nullable cost-basis percentage and valid per-position comparison baselines |
| Public market/news hooks and regressions | Reattach pending public requests after successful identity hydration clears the cache |
| Portfolio hook/tests | Expose quote loading/error/refetch and provenance without changing account/mutation isolation |
| Market types/normalization/tests | Add movement availability; avoid ranking unknown/nonfinite comparisons |
| ML market-data route/test | Mark a one-session quote's previous-close comparison unavailable |
| Dashboard layout and initial page motion | Keep initial server/client markup consistent for reduced-motion browsers |

Security: existing account-specific query keys and mutation ownership checks
remain intact. Stories introduce no extra fetches or private-data sharing.
Public query keys subscribe to the current user identity so successful sign-in reattaches queries after AuthSync clears the cache. Request URLs remain public; private cache clearing and stale-profile guards are preserved. A pending query stays in a loading state instead of briefly reporting no quotes. Initial profile failure with an unchanged null identity remains a follow-up in [issue176](https://github.com/aaron-seq/Roneira-AI-HIFI/issues/176).
Performance is linear over fetched instruments/holdings. Reverting the slice
removes the stories/additive fields; there is no schema or data migration.

## Validation and reproduction

At the time, the suites passed 312 web tests and 202 ML tests, plus lint, type checks and the production build.
Financial regressions cover signed/flat/unknown comparisons, missing quotes, invalid
FX/holdings, overflow, zero cost basis, partial-book denominators and the mixed
invalid comparison baseline. Hook/page tests cover loading, quote failure/retry,
account isolation and editable holdings during unavailable valuation.

Real local browser checks passed 25 states and 10 flows. Sixteen story states cover market/portfolio at 320/390/768/1440 pixels in
both themes with zero detected WCAG A/AA findings or horizontal overflow.
Dashboard routes rendered; actual login, holding create/edit/delete, watchlist
alert save, authenticated prediction, injected quote failure/retry and role-protected
admin checks passed. Browser data uses synthetic committed holdings with actual
Yahoo quote responses; a separate injected provider error is labelled as a fixture.
Anonymous signup rendering was checked separately from authenticated signup redirection. No page exceptions or React hydration errors remained after initial motion fixes. Independent review covered valuation baselines, provider provenance, account isolation and the public-query hydration fix.
The captured snapshot had usable prices for 11 of 12 configured regional indices and all six synthetic holdings; missing coverage remained explicit. Yahoo daily data exposed exchange session dates, with provider as-of time unavailable.

![Actual market stories at 390px](data-stories-market-390.png)

![Synthetic local holdings with actual quotes at 390px](data-stories-portfolio-390.png)

Run the documented root lint/type/web/build commands and the ML pytest suite.
Ordinary application startup does not seed or migrate a hosted project. Revert the complete stories slice
to roll back; no migration reversal or user-data change is required.
