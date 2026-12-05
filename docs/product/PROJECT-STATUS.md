# Project status and continuation

Last verified: 2026-12-05 12:30 IST (UTC+05:30), against `main` at `374439d` and the open pull requests below.

- Repository: [aaron-seq/Roneira-AI-HIFI](https://github.com/aaron-seq/Roneira-AI-HIFI)
- Tracking: [Project #16](https://github.com/users/aaron-seq/projects/16) and [Milestone M5](https://github.com/aaron-seq/Roneira-AI-HIFI/milestone/5)
- Product requirements and roadmap: [product plan](README.md)
- Decisions: [ADRs](../adr/README.md) and the [decision log](#decisions) below
- Security: [threat model](../security/THREAT-MODEL.md)
- Contributing and test requirements: [CONTRIBUTING.md](../../CONTRIBUTING.md#testing-requirements)

This file is where to resume work. When it disagrees with GitHub, the issue and pull request state on GitHub is correct; fix this file.

## Active goal

M5 is a patched, honest and bounded public prototype. Ten of its 16 issues have a reviewed, open pull request. None are merged yet.

## Current state

### Pull requests ready for review

All four are marked ready for review, and CI passes on each head commit. A trial merge of the four heads onto `main` (with `git merge-tree`, 2026-12-05) has no conflicts. Merge them in this order:

| Order | Pull request | Closes | Head |
|---|---|---|---|
| 1 | [#234](https://github.com/aaron-seq/Roneira-AI-HIFI/pull/234) Patch dependencies with published advisories and make the security scan gate | #219, #220 | `c939a38` |
| 2 | [#237](https://github.com/aaron-seq/Roneira-AI-HIFI/pull/237) Fix five verified defects | #203, #221, #224, #225, #226 | `9574cc6` |
| 3 | [#235](https://github.com/aaron-seq/Roneira-AI-HIFI/pull/235) Limit prediction history writes to the row owner | #202 | `3609d91` |
| 4 | [#236](https://github.com/aaron-seq/Roneira-AI-HIFI/pull/236) Remove verified dead code, correct product claims and cut docs by 19% | #205, #227 | `d9acdb1` |
| 5 | The pull request that adds this file. It is stacked on #236; retarget it to `main` once #236 merges | none | |

After #235 merges, apply its new migration to the hosted database. [DEPLOYMENT.md](../../DEPLOYMENT.md) lists the order.

### Open work

| Issue | State in Project #16 | Notes |
|---|---|---|
| [#222](https://github.com/aaron-seq/Roneira-AI-HIFI/issues/222) Public market-data, chart-history and news routes accept unbounded input | Ready (M5) | Next to pick up |
| [#223](https://github.com/aaron-seq/Roneira-AI-HIFI/issues/223) Stock search hides provider failures | Ready (M5) | |
| [#228](https://github.com/aaron-seq/Roneira-AI-HIFI/issues/228), [#229](https://github.com/aaron-seq/Roneira-AI-HIFI/issues/229), [#230](https://github.com/aaron-seq/Roneira-AI-HIFI/issues/230) Quick predict, login messages, chart spans | Backlog (M5) | |
| [#231](https://github.com/aaron-seq/Roneira-AI-HIFI/issues/231) Private vulnerability channel, dependency alerts, branch protection | Backlog (M5) | Repository settings; only the owner can change them |
| [#232](https://github.com/aaron-seq/Roneira-AI-HIFI/issues/232) Role-escalation regression never runs | Backlog | Test gap |
| [#233](https://github.com/aaron-seq/Roneira-AI-HIFI/issues/233) Indian-listing rule duplicated four times | Backlog | Tech debt |
| [#238](https://github.com/aaron-seq/Roneira-AI-HIFI/issues/238) Price-alert audit failure is silently dropped | Backlog | Found in review of #237 |
| [#239](https://github.com/aaron-seq/Roneira-AI-HIFI/issues/239) CI does not scan transitive Python dependencies | Backlog | Found in review of #234 |
| [#240](https://github.com/aaron-seq/Roneira-AI-HIFI/issues/240) Screener error copy always blames a cold start | Backlog | Found in review of #237 |

### Decisions the owner needs to make

1. Review and merge the pull requests above, in order.
2. Change the repository settings in #231.
3. Replace the repository's About text, which still describes React, Express and Flask. Proposed: "Next.js stock research and portfolio tracker with a FastAPI ML service. Forecasts are heuristic, shown with their limits, and are not investment advice."
4. Decide whether usernames may be publicly listed (GAP-17 below).
5. Accept or override the Later recommendation for FEAT-001 below.

## Decisions

Recommendations recorded here are not owner acceptance. Each Later item names the evidence that reopens it.

| ID | Subject | Decision | Reopen when |
|---|---|---|---|
| FEAT-001 | Realized gains, dividends and a named return figure | Later (2026-12-04) | M5 defects are closed, **and** either the owner's own two-week trial of a free ledger (Wealthfolio or Portfolio Performance) logs a gap only an in-app ledger fixes, or a user other than the owner asks for realized P&L |
| GAP-14 | Screener load: `/api/screener` needs no sign-in, and concurrent cold-cache requests each rebuild the screener dataset in the ML service, competing with `/predict` | Later (2026-12-05) | More than one active account uses the screener, or ML logs show overlapping dataset builds or provider rate limits during `/predict` |
| GAP-15 | Alert evaluation reads at most one page of armed alerts, and skips alerts whose quote is missing without retrying | Later (2026-12-05) | Armed alerts pass 500, or any report of an alert that did not fire |
| GAP-17 | Username sign-in lets anyone list usernames and user IDs through the Data API ([migration 008](../../supabase/migrations/008_fix_anon_username_lookup.sql)) | Owner decision (2026-12-05) | Before inviting anyone other than the owner, or as soon as the owner decides usernames are private |
| GAP-18 | When the profile fails to load, the client ignores the error and falls back to the default role and to sign-up metadata for name and preferences. Saving Settings then overwrites the stored preferences, username and full name | Later (2026-12-05) | The next change to `AuthSync` or Settings, or the first report of reverted preferences |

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
| Unmerged fixes | Until #234 merges, `main` runs dependency versions with published advisories | Merge #234 first |
| No private reporting channel or branch protection | Reports may arrive in public issues; `main` accepts direct pushes | #231 (owner) |
| Partial dependency scanning | Python transitive and range-pinned packages are not scanned | #239 |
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
  - Build now: the remaining M5 issues.
  - Later with a trigger: FEAT-001, GAP-14, GAP-15, GAP-18.
  - Awaiting the owner: GAP-17.
  - Nothing is rejected or marked spike-first.

## Resume here

1. Read this file and the open pull requests.
2. Once they are merged:
   - delete the merged branches;
   - apply the new migration to the hosted database;
   - retarget or rebase anything still stacked.
3. Take #222, then #223, from Ready in Project #16. Write a failing test first, as [CONTRIBUTING.md](../../CONTRIBUTING.md#fixing-a-reported-issue) describes.
4. Before starting a feature, check its row in the decision log.
5. Run the [checks](../../README.md#training-and-testing) before pushing; the pre-commit hook runs most of them.
6. Update this file whenever a milestone moves.
