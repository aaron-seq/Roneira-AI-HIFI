# Project status and continuation

Last verified: 2026-12-22, against `main` at `2f52943`.

- Repository: [aaron-seq/Roneira-AI-HIFI](https://github.com/aaron-seq/Roneira-AI-HIFI)
- Tracking: [Project #16](https://github.com/users/aaron-seq/projects/16) and [Milestone M5](https://github.com/aaron-seq/Roneira-AI-HIFI/milestone/5)
- Product requirements: [product plan](README.md)
- Decisions: [ADRs](../adr/README.md) and the [decision log](#decisions) below
- Security: [threat model](../security/THREAT-MODEL.md)
- Contributing and test requirements: [CONTRIBUTING.md](../../CONTRIBUTING.md#testing-requirements)

This file is where to resume work. When it disagrees with GitHub, the issue and pull request state on GitHub is correct; fix this file.

## Roadmap

| When | Outcome | Tracking |
|---|---|---|
| Now | Finish M5: a patched, honest and bounded public prototype | [Milestone M5](https://github.com/aaron-seq/Roneira-AI-HIFI/milestone/5), the open pull requests and the owner actions below |
| Done | Fix profile loading, so a failed request cannot make an account look empty or overwrite its settings | GAP-18 below |
| Later | Record trades, cash and dividends, then realized profit and loss and a named return | FEAT-001 below; [#182](https://github.com/aaron-seq/Roneira-AI-HIFI/issues/182) (archived) |
| Later | Judge forecasts on outcomes that were still in the future when they were made | [ADR 0015](../adr/0015-prospective-forecast-evidence.md) |
| Later | Compare horizons side by side and plan portfolio risk | [ADR 0011](../adr/0011-indian-equity-risk-planning.md) |
| Not planned | Paid hosting | [Open-source and hosting PRD](open-source-hosting-prd.md) |

Later items have no date. Each waits for the evidence named in its record. Unscheduled proposals are in [IDEAS.md](../../IDEAS.md).

## Current state

GitHub holds the live state: [open pull requests](https://github.com/aaron-seq/Roneira-AI-HIFI/pulls), [open issues](https://github.com/aaron-seq/Roneira-AI-HIFI/issues) and [Project #16](https://github.com/users/aaron-seq/projects/16). This page does not copy it.

### Owner actions

1. Check `ML_BACKEND_URL` and `ML_SERVICE_TOKEN` for Production in Vercel, then redeploy. The live site has no prices or forecasts, because the web app reports that its market service is not configured.
2. Apply migrations 016 and 017 to the hosted database if it does not have them; [DEPLOYMENT.md](../../DEPLOYMENT.md) lists the order. Until it has 017, price-alert changes are missing from the audit log.
3. Change the repository settings in [#231](https://github.com/aaron-seq/Roneira-AI-HIFI/issues/231), and replace the About text, which still describes React, Express and Flask. Proposed: "Next.js stock research and portfolio tracker with a FastAPI ML service. Forecasts are heuristic, shown with their limits, and are not investment advice."
4. Decide whether usernames may be publicly listed (GAP-17 below). No app code needs that access any more.
5. Accept or override the Later recommendation for FEAT-001 below.

## Decisions

Recommendations recorded here are not owner acceptance. Each Later item names the evidence that reopens it.

| ID | Subject | Decision | Reopen when |
|---|---|---|---|
| FEAT-001 | Realized gains, dividends and a named return figure | Later (2026-12-04) | M5 defects are closed, **and** either the owner's own two-week trial of a free ledger (Wealthfolio or Portfolio Performance) logs a gap only an in-app ledger fixes, or a user other than the owner asks for realized P&L |
| GAP-14 | Screener load: `/api/screener` needs no sign-in, and concurrent cold-cache requests each rebuild the screener dataset in the ML service, competing with `/predict` | Later (2026-12-05) | More than one active account uses the screener, or ML logs show overlapping dataset builds or provider rate limits during `/predict` |
| GAP-15 | Alert evaluation reads at most one page of armed alerts, and skips alerts whose quote is missing without retrying | Later (2026-12-05) | Armed alerts pass 500, or any report of an alert that did not fire |
| GAP-17 | Anyone can list usernames and user IDs through the Data API ([migration 008](../../supabase/migrations/008_fix_anon_username_lookup.sql)). Sign-in needed this until #243; after it, the policy and grant can be dropped | Owner decision (2026-12-05) | Before inviting anyone other than the owner, or as soon as the owner decides usernames are private |
| GAP-18 | When the profile failed to load, the client ignored the error and fell back to the default role and to sign-up metadata for name and preferences. Saving Settings then overwrote the stored preferences, username and full name | Done (2026-12-22) in [#253](https://github.com/aaron-seq/Roneira-AI-HIFI/pull/253) | Any report of saved settings being replaced |

### FEAT-001 record

- **Segment and job:** an investor who has bought, sold and received dividends over years wants realized and unrealized P&L, plus a return figure they understand, to judge past decisions.
- **Evidence:** moderate for the segment in general, from public trackers of comparable projects. For this repository it is only a hypothesis: no external user has been observed (every issue and pull request is by the owner).
- **Alternatives:**
  - Free open-source ledgers already provide transaction import, realized P&L and time- and money-weighted returns.
  - The [README](../../README.md#what-you-can-do) lists unrealized P&L only; realized P&L is not offered.
- **Riskiest assumption:** someone other than the maintainer will record trades here rather than in those tools.
- **Kill criterion:** no account other than the owner's records a transaction within 90 days of release.
- **Before any UI:**
  - a pure-function cost-basis spike;
  - an accepted [ADR 0005](../adr/0005-ledger-and-performance-accounting.md).
- **Smallest slice:** buy and sell entries in the existing `portfolio_transactions` table, with realized P&L per position under one stated cost-basis method.

## Risks

The [delivery plan risk register](delivery-plan.md#risk-register) keeps the long-standing risks. These are the risks that are live now:

| Risk | Exposure | Control |
|---|---|---|
| No private reporting channel or branch protection | Reports may arrive in public issues; `main` accepts direct pushes | #231 (owner) |
| Decisions without user evidence | No external user observed; segment evidence is a hypothesis | Hypotheses and tests below |

## Product state

- **Segments:**
  - Indian and US equity holders, including mixed INR/USD portfolios, are the primary users ([portfolio PRD](portfolio-prd.md)).
  - Analysts reviewing their own decisions are secondary.
  - Evidence grade for both, in this repository: hypothesis.
- **Open hypotheses and their tests:**
  1. Someone other than the owner uses the hosted app. Test: the owner counts other accounts with an aggregate database query. No analytics exist, and adding them needs a separate decision.
  2. The owner's own trades expose a gap that free ledgers do not cover. Test: a two-week trial, logging each gap.
- **Candidates by decision:**
  - Build now: nothing beyond the open pull requests.
  - Done: GAP-18.
  - Later with a trigger: FEAT-001, GAP-14, GAP-15.
  - Awaiting the owner: GAP-17.
  - Nothing is rejected or marked spike-first.

## Resume here

1. Read this file and the open pull requests.
2. Once they are merged, delete the merged branches.
3. Take the next item in the [roadmap](#roadmap). Write a failing test first, as [CONTRIBUTING.md](../../CONTRIBUTING.md#fixing-a-reported-issue) describes.
4. Before starting a feature, check its row in the decision log.
5. Run the [checks](../../README.md#training-and-testing) before pushing; the pre-commit hook runs most of them.
6. Update this file whenever a milestone moves.
