# Threat model

Last reviewed: 2026-12-22, against `main` at `7939c1f` and the M5 changes for #222, #223, #228, #229 and #230. Review it again when a trust boundary, secret or privileged route changes.

**Scope:**

- the Next.js web app and its route handlers;
- Supabase Auth and Postgres;
- the FastAPI ML service;
- the scheduled alert job;
- calls to market and news providers.

Out of scope: the security of the hosting platforms themselves (Vercel, Supabase, Render) and of the providers.

The [architecture guardrails](../../ARCHITECTURE.md#guardrails) list the controls in detail.

Never report a suspected vulnerability in a public issue. No private reporting channel is enabled yet ([#231](https://github.com/aaron-seq/Roneira-AI-HIFI/issues/231)). Until one is, ask the repository owner for a private route and leave the details out of that request, as [CONTRIBUTING.md](../../CONTRIBUTING.md#code-style-guidelines) describes.

## What needs protecting

| Asset | Why it matters |
|---|---|
| Accounts and sessions | Control every private record below |
| Portfolios, watchlists, alerts, preferences | Private financial data, visible only to its owner |
| Audit log | Evidence of who changed what. It must stay append-only, and the actor recorded on each row must not be forgeable |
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
| Browser to Supabase Data API | Anon key plus the user's session token | Row-level security on every public table; the role lock; an [append-only audit log](../../supabase/migrations/009_audit_log_hard_append_only.sql), whose rows change only when account deletion clears `user_id` ([migration 015](../../supabase/migrations/015_audit_account_deletion.sql)), with the actor bound by the database ([migration 014](../../supabase/migrations/014_trusted_audit_writes.sql)) |
| Browser to Next.js route handlers | Session cookies and request input | Session checks in each private route; zod validation ([`validation.ts`](../../src/lib/server/validation.ts)); per-IP rate limits ([`rate-limit.ts`](../../src/lib/server/rate-limit.ts)) |
| Route handler to Supabase with the service-role key | Reads and writes that bypass row-level security | Server-only variable, used by five routes. The audit-log, portfolio-history and predict routes use it after a session check, and the alert job after the cron-secret check. The username route uses it before authentication, to look up the email for a sign-in and to check whether a username is taken, and after sign-in to write the login audit row |
| Next.js to the ML service | Forecast and screener requests | Shared token compared in constant time. The service refuses requests when the token is unset ([`ml/app/main.py`](../../ml/app/main.py)) |
| Scheduler to the alert job | Notification writes for every user | The job runs only with `Authorization: Bearer $CRON_SECRET` and rejects every call when the secret is unset |
| Providers to the server | Quotes, history and news | Outbound timeouts on every server-side fetch. Non-finite prices are dropped before use. When every search or news provider is down or not configured, the route returns an error, not an empty result |
| Dependencies to the build | Code that runs at build time and at runtime | CI and the Vercel build install with `npm ci`. CI's Trivy scan fails on fixable high or critical advisories, including npm dev dependencies |

## Known gaps

Each gap is tracked in public at a level of detail that is safe to publish.

| Gap | Tracking |
|---|---|
| No private vulnerability reporting, dependency alerts or branch protection | [#231](https://github.com/aaron-seq/Roneira-AI-HIFI/issues/231), owner setting |
| A signed-in user can still post two audit event types about themselves (logout, settings change) with values the server does not verify. Only the actor is server-bound | Narrowed in [#237](https://github.com/aaron-seq/Roneira-AI-HIFI/pull/237) and [#238](https://github.com/aaron-seq/Roneira-AI-HIFI/issues/238); treat them as reports, not proof |
| Migration 016 limits prediction-history writes to the row owner. Whether the hosted database has it is not verified | [#235](https://github.com/aaron-seq/Roneira-AI-HIFI/pull/235); applying it is an owner step |
| The role-lock regression test never runs in CI | [#232](https://github.com/aaron-seq/Roneira-AI-HIFI/issues/232) |
| Migration 017 audits price-alert changes in the database. The web app no longer reports them, so they go unrecorded until the hosted database has it | [#238](https://github.com/aaron-seq/Roneira-AI-HIFI/issues/238); applying it is an owner step |
| Python transitive and range-pinned packages are not scanned; two security-job actions use tags | [#239](https://github.com/aaron-seq/Roneira-AI-HIFI/issues/239) |
| Rate limits are counted per instance when Upstash is not configured, or when it fails or times out | By design; configure Upstash for shared limits |
| Screener load, username listing and profile-failure fallbacks | GAP-14, GAP-17 and GAP-18 in the [decision log](../product/PROJECT-STATUS.md#decisions) |
