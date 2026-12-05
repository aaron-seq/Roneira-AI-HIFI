# Threat model

Last reviewed: 2026-12-05, against `main` at `374439d` and the open M5 pull requests. Review it again when a trust boundary, secret or privileged route changes.

**Scope:**

- the Next.js web app and its route handlers;
- Supabase Auth and Postgres;
- the FastAPI ML service;
- the scheduled alert job;
- calls to market and news providers.

Out of scope: the security of the hosting platforms themselves (Vercel, Supabase, Render) and of the providers.

The [architecture guardrails](../../ARCHITECTURE.md#guardrails) list the controls in detail. Report suspected vulnerabilities privately, as [CONTRIBUTING.md](../../CONTRIBUTING.md#code-style-guidelines) describes. Never open a public issue for one.

## What needs protecting

| Asset | Why it matters |
|---|---|
| Accounts and sessions | Control every private record below |
| Portfolios, watchlists, alerts, preferences | Private financial data, visible only to its owner |
| Audit log | Evidence of who changed what; it must stay append-only and unforgeable |
| Prediction history | Evidence for forecast evaluation ([ADR 0015](../adr/0015-prospective-forecast-evidence.md)); it must not be forgeable |
| Server secrets | Service-role key, ML service token, cron secret and provider keys. Each grants access or spends quota |
| Provider quota | Free tiers are small; exhausting them takes data away from every user |

## Who can act

- **Anyone on the internet.** They can call public routes and the Supabase Data API with the public anon key, which ships to every browser.
- **A signed-in user.** They hold a session and can call the Data API directly, bypassing the UI.
- **An admin**, identified by the `role` column. Users cannot change their own role ([migration 010](../../supabase/migrations/010_lock_user_role.sql)).
- **The supply chain:** npm and pip packages, GitHub Actions and container images.
- **Market data providers.** Their responses can be late, partial or wrong.

## Trust boundaries

| Boundary | What crosses it | Main controls |
|---|---|---|
| Browser to Supabase Data API | Anon key plus the user's session token | Row-level security on every public table; the role lock; [append-only audit](../../supabase/migrations/009_audit_log_hard_append_only.sql) with [trusted writers](../../supabase/migrations/014_trusted_audit_writes.sql) |
| Browser to Next.js route handlers | Session cookies and request input | Session checks in each private route; zod validation ([`validation.ts`](../../src/lib/server/validation.ts)); per-IP rate limits ([`rate-limit.ts`](../../src/lib/server/rate-limit.ts)) |
| Route handler to Supabase with the service-role key | Writes that bypass row-level security | Server-only variable. It is used only by the audit-log, username, alert-cron, portfolio-history and predict routes, and each route establishes the caller first |
| Next.js to the ML service | Forecast and screener requests | Shared token compared in constant time. The service refuses requests when the token is unset ([`ml/app/main.py`](../../ml/app/main.py)) |
| Scheduler to the alert job | Notification writes for every user | The job runs only with `Authorization: Bearer $CRON_SECRET` and rejects every call when the secret is unset |
| Providers to the server | Quotes, history and news | Outbound timeouts on every server-side fetch. Non-finite prices are dropped before use. Search still reports some provider failures as "no match" ([#223](https://github.com/aaron-seq/Roneira-AI-HIFI/issues/223)) |
| Dependencies to the build | Code that runs at build time and at runtime | `npm ci` from the lockfile. A Trivy scan fails CI on fixable high or critical advisories, including npm dev dependencies ([#234](https://github.com/aaron-seq/Roneira-AI-HIFI/pull/234), open) |

## Known gaps

Each gap is tracked in public at a level of detail that is safe to publish.

| Gap | Tracking |
|---|---|
| No private vulnerability reporting, dependency alerts or branch protection | [#231](https://github.com/aaron-seq/Roneira-AI-HIFI/issues/231), owner setting |
| Published dependency advisories on `main` until #234 merges | [#219](https://github.com/aaron-seq/Roneira-AI-HIFI/issues/219) |
| Prediction-history writes are not yet limited to the row owner | [#202](https://github.com/aaron-seq/Roneira-AI-HIFI/issues/202), fixed in [#235](https://github.com/aaron-seq/Roneira-AI-HIFI/pull/235) (open) |
| Public market-data and news routes accept unbounded input | [#222](https://github.com/aaron-seq/Roneira-AI-HIFI/issues/222) |
| The role-lock regression test never runs in CI | [#232](https://github.com/aaron-seq/Roneira-AI-HIFI/issues/232) |
| A failed price-alert audit write is silently dropped | [#238](https://github.com/aaron-seq/Roneira-AI-HIFI/issues/238) |
| Python transitive and range-pinned packages are not scanned; two security-job actions use tags | [#239](https://github.com/aaron-seq/Roneira-AI-HIFI/issues/239) |
| Rate limits are counted per instance when Upstash is not configured | By design; set Upstash for shared limits |
| Screener load, username listing and profile-failure fallbacks | GAP-14, GAP-17 and GAP-18 in the [decision log](../product/PROJECT-STATUS.md#decisions) |
