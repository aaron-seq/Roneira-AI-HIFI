# Roneira AI HIFI — Deployment Guide

Three deployment targets, one for each canonical surface. Development can use
Docker through the Supabase CLI; production uses the targets below rather than
the deleted legacy Docker Compose services.

| Surface | Target | What it runs |
|---|---|---|
| `src/` | **Vercel** | The Next.js app: UI and API route handlers. `vercel.json` describes it. |
| `ml/` | **Render** (prototype recipe) or **Railway** | `uvicorn app.main:app` — the FastAPI ML service. |
| `supabase/` | **Supabase** (hosted) | Postgres, Auth, RLS policies, audit triggers. |

Request routing and trust boundaries are described in
[Architecture](ARCHITECTURE.md#system-shape).

---

## 1. Supabase

1. Create a project at https://supabase.com.
2. Apply every `supabase/migrations/*.sql` file **in filename order**
   (`004` is absent). For CLI deployment, link the intended project with
   `npx supabase link --project-ref <project-ref>` before `npx supabase db push`.
   - 007 fixes admin-policy recursion, which breaks every request touching
     users, holdings, transactions and audit_log; 008 fixes anon username
     lookup, without which username login breaks (see
     [Architecture](ARCHITECTURE.md#database-supabase-postgres)). 009 makes
     `audit_log` append-only via triggers, even for a `service_role` connection.
   - 010 locks self-edits of the user role. 011 and 012 add price-alert state and
     atomic alert/notification delivery, which the cron needs.
   - Apply 013 (portfolio valuation snapshots) before deploying the portfolio
     history routes.
   - 014 removes direct client audit INSERT. Deploy the trusted audit-writing
     routes before or with it, and keep both the routes and the restrictive
     permissions during a rollback.
   - Run 015 as the trusted migration owner. It repairs Auth hard-delete: audit
     events are kept and their live profile links are cleared. It does not erase
     retained personal data or authorize production account deletion. See
     [ADR 0002](docs/adr/0002-audit-retention-on-account-deletion.md) for retained
     data and rollback limits.
   - Apply 017 before deploying the web app that no longer posts price-alert
     audit events; without it, that app's alert changes are not audited.
   - Never apply `supabase/seed.sql` or the disposable
     `supabase/tests/bootstrap.sql` to a hosted project.
3. From Settings → API, copy the project URL, the `anon` key, and the
   `service_role` key.

## 2. ML service (`ml/`)

Railway and Render both work; the service is a standard uvicorn app.

- **Root directory:** `ml`
- **Start command:** `uvicorn app.main:app --host 0.0.0.0 --port $PORT`
  (already in `ml/Procfile`; Railway also reads `ml/railway.json` until
  2027-01-01, see [Railway dashboard setup](#railway-dashboard-setup))
- **Python:** `3.11.9`; `ml/runtime.txt` for Railway and `PYTHON_VERSION` for Render
- **Build:** `pip install -r requirements.txt`

### Render setup for the Vercel prototype

The root [render.yaml](render.yaml) deploys only the Python web service. It
selects the **free** instance plan, pins Python explicitly through
`PYTHON_VERSION`, checks `/health`, and generates a new private
`ML_SERVICE_TOKEN`. It creates no database or disk and does not move the
Vercel app or Supabase data. No production secret is stored in the file.

1. Sign in to [Render](https://dashboard.render.com/) and check for an existing
   ML service connected to this repository. Reuse it when appropriate rather
   than creating a duplicate. Its root must be `ml`, not the retired
   `ml-service` or `backend` directory.
2. For a new service, open [Deploy to Render](https://render.com/deploy?repo=https://github.com/aaron-seq/Roneira-AI-HIFI)
   or choose **New → Blueprint**, connect this repository and select `main`.
   Review the plan: one free Python web service from the root `render.yaml`.
   Confirm the instance is Free before applying. The dashboard must accept
   the Blueprint; a local YAML check does not establish account eligibility,
   quota or hosted build success.
3. For an existing manually managed service, use these equivalent settings.
   Do not import a second Blueprint over it without reviewing resource
   ownership. Generate a new token privately and set it as `ML_SERVICE_TOKEN`
   in that service's environment.

   | Setting | Value |
   |---|---|
   | Repository / branch | `aaron-seq/Roneira-AI-HIFI` / `main` |
   | Runtime | Python |
   | Root Directory | `ml` |
   | Build command | `pip install -r requirements.txt` |
   | Start command | `uvicorn app.main:app --host 0.0.0.0 --port $PORT` |
   | Health Check Path | `/health` |
   | Environment | `PYTHON_VERSION=3.11.9`, private `ML_SERVICE_TOKEN` |

4. Wait for the service to become **Live**. Copy the actual public HTTPS base
   URL from its dashboard, then check `<base-url>/health`. Do not guess an
   `onrender.com` hostname from the service name. Check that the response
   reports the expected model load state as well as HTTP 200.
5. In Render's environment settings, reveal/copy the generated service token
   privately. Bind the URL and that same token in Vercel Production using
   [the connection steps below](#connect-the-ml-service-to-vercel-production),
   then redeploy Vercel and verify nonempty quote/history responses. A Live
   Render service alone does not restore the web app.

The Free plan is a prototype starting point, not a claim of production
capacity or uninterrupted availability. Render documents idle spin-down and
cold starts for free web services. This app's quote/history upstream deadline
is **10 seconds**, so a waking service can fail the first chart request even
when configuration is correct. Allow the service to finish starting and retry
for a demonstration; measure latency and memory before selecting an always-on
paid instance. Do not silently upgrade a plan. Random Forest fitting also
consumes resources per prediction, so committed artifacts alone do not prove
that the free instance is sufficient.

Keep Render and Vercel's token values identical. Use a newly generated value
for this connection rather than reusing one from another host. Do not copy
Supabase service-role credentials into Render: the current ML app does not
need them. Keep the previous host available until the web routes are verified;
switching the Vercel URL does not stop an old service or its billing. Roll back
only to a known healthy target with its matching token, then redeploy Vercel.

References: Render's [official FastAPI example](https://github.com/render-examples/fastapi),
[Blueprint specification](https://render.com/docs/blueprint-spec),
[Python versions](https://render.com/docs/python-version) and
[free service limits](https://render.com/docs/free).

### Railway dashboard setup

Open the existing Railway project and select the service connected to this
repository. Set these dashboard values before deploying `main`:

| Setting | Value |
|---|---|
| Repository / branch | `aaron-seq/Roneira-AI-HIFI` / `main` |
| Root Directory | `/ml` |
| Builder | Railpack |
| Python | `3.11.9`, read from `ml/runtime.txt` |
| Build/install override | Leave automatic; Railpack installs `requirements.txt` |
| Start command | `uvicorn app.main:app --host 0.0.0.0 --port $PORT` |
| Health check | `/health` |

The retired `ml-service/` tree is not the current service. Railpack supports
`runtime.txt`; an existing `RAILPACK_PYTHON_VERSION` or mise-compatible version
file takes precedence, so check for an old override if the build selects another
Python version.

**Legacy config file:** Railway has deprecated Config as Code (`railway.json` /
`railway.toml`), and new services cannot opt into it. For existing services,
Railway reads the file on every deploy until a hard cutoff on **2027-01-01**,
and the file overrides dashboard values
([Railway docs](https://docs.railway.com/infrastructure-as-code)). Railway also
reads a file at the service root when no Config File path is set; with Root
Directory `/ml`, that is `ml/railway.json`. That file selects Railpack and the
same start and health settings as the table. Set the dashboard values
explicitly. To stop using the file, first clear the service's Config File path,
then delete `ml/railway.json` and push that deletion.

For durable managed configuration, import the existing target into Railway's
current Infrastructure as Code workflow and review its plan before applying it.
Preserve service/domain/environment identities and secret bindings; do not
replace the project or rotate credentials as part of an unreviewed import.
This connection-repair guide does not provision an IaC stack or accept a paid
resource plan.

Add `ML_SERVICE_TOKEN` under the service's Variables and copy the same value to
Vercel's server-side `ML_SERVICE_TOKEN` setting. Do not put it in Git, a
public-prefixed variable or a chat message.

Deploy the service, then use **Settings → Networking → Generate Domain** to
obtain its public HTTPS base URL. Check that `<base-url>/health` returns HTTP 200.
This proves process health, not successful provider access or a matching caller
token. Complete the Vercel steps below before declaring market data restored.
Check the project's plan and usage before selecting any paid resource.

References: Railway's [monorepo paths](https://docs.railway.com/deployments/monorepo),
[builder settings](https://docs.railway.com/config-as-code/reference#specify-the-builder)
and Railpack's [Python support](https://railpack.com/languages/python/).

No training step at deploy — the trained artifacts are committed under
`ml/artifacts/generated`, so deployment does not run offline training.
Ship model files and their metadata together. The current bundles are trained for
30 observed sessions and use `origin-inclusive-v2`; older bundles fail compatibility
checks and produce a disclosed no-change fallback. `/health` reports readiness only
for a compatible loaded artifact. Deploy the API contract, UI and bundled artifacts
together; rollback by reverting the complete change. TensorFlow training is disabled.

**Required environment variable:**

| Variable | Value |
|---|---|
| `ML_SERVICE_TOKEN` | A shared secret. Generate with `openssl rand -hex 32`. |

This is not optional. The service is publicly routable so Vercel can reach it,
and CORS is a browser policy that does nothing against a non-browser client — so
the token is what actually keeps `/predict`, `/market-data`, `/history` and
`/screener` closed. Without it those endpoints return **503** rather than
serving unauthenticated traffic.

`/` and `/health` stay open, so the platform's health check works unmodified.
FastAPI's `/docs`, `/redoc` and `/openapi.json` are also open; they expose the
API schema, which is already public in this repository.

Optional: `ML_MODEL_DIR` (defaults to `artifacts/generated`).

## 3. Web app (`src/`) — Vercel

Import the repository; Vercel detects Next.js. Set these in
Settings → Environment Variables:

Use Node >=22.12 as required by `package.json`. Local checks use `npm ci` and
the committed lockfile; verify the selected Vercel runtime before deploying.

| Variable | Notes |
|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | From step 1 |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | From step 1 |
| `SUPABASE_SERVICE_ROLE_KEY` | From step 1. Server-side only — never expose it |
| `ML_BACKEND_URL` | The deployed ML service URL from step 2 |
| `ML_SERVICE_TOKEN` | **Must be byte-identical to step 2's value** |
| `CRON_SECRET` | Required for the scheduled in-app price alerts; generate a separate secret |

Note `ML_BACKEND_URL` is deliberately **not** `NEXT_PUBLIC_`-prefixed. It is read
only by server-side route handlers; the prefix would make the internal hostname
eligible for inlining into a client bundle.

### Connect the ML service to Vercel Production

In the Vercel project's **Settings → Environment Variables**, select the
**Production** environment and set:

- `ML_BACKEND_URL`: the actual Render or Railway HTTPS base URL, without `/health` or
  another endpoint path. Do not use `localhost`, `127.0.0.1` or an old service
  hostname that has not been verified. `NEXT_PUBLIC_ML_BACKEND_URL` is not read
  by the server routes.
- `ML_SERVICE_TOKEN`: exactly the same secret as the selected ML service's value.

Redeploy the latest production deployment after saving the settings. Preview
environments require their own explicit configuration if they also need the
service.

Verify these web routes return actual data, using the production site URL:

```text
/api/market-data?symbols=%5ENSEI
/api/market-data/history?symbol=%5ENSEI&interval=1day&range=1month
```

The first response must contain a NIFTY 50 quote; the second must contain a
nonempty `candles` array. HTTP 200 alone does not prove the first. Twelve Data
errors are ignored, and the ML service drops symbols that yfinance cannot fetch.
If the ML service answers but no provider returns the symbol, the quote request
returns 200 with an empty `data` array, cached for 60 seconds. A history request
in the same situation returns an error status instead of empty candles. An HTTP 200 from the backend's
`/health` endpoint does not exercise these authenticated provider calls. Do not
post the shared token while collecting diagnostics.

Optional provider keys (each missing one degrades a single feature rather than
breaking the app): `ALPHA_VANTAGE_API_KEY`, `FINNHUB_API_KEY`, `NEWS_API_KEY`,
`TWELVE_DATA_API_KEY`, and
`UPSTASH_REDIS_URL` / `UPSTASH_REDIS_TOKEN` for rate limiting shared across
serverless instances rather than per warm instance.

The two schedules in `vercel.json` call `/api/cron/alerts` after market close.
They require migration 012 and `CRON_SECRET`. Check the hosting plan's cron
limits and execution logs; local `npm run dev` does not run the schedule. See
[ADR 0001](docs/adr/0001-alerts-on-vercel-cron.md) for session/re-arm semantics.

See `.env.example` for the full annotated list.

---

## Verifying a deployment

`/health` reports `uptime` as elapsed seconds since this worker initialized the
application module, measured with a monotonic clock. A worker restart resets it;
replicas have separate clocks. It is not Unix time, service availability history,
or evidence that authenticated data requests succeed.

```bash
# ML service is up (no token needed for /health)
curl https://<ml-host>/health

# ML data endpoints are actually closed
curl -s -o /dev/null -w '%{http_code}\n' https://<ml-host>/screener
# expect 401 (token configured) or 503 (token missing) -- never 200
```

Then load the Vercel URL and open the predictions page. If predictions return a
502, inspect the sanitized Vercel function log: `upstreamStatus:401` indicates a
token mismatch; `upstreamStatus:503` can indicate a missing backend token. Logs
contain only the failure code, reason and upstream status. Do not log tokens,
configured URLs or upstream response bodies.

## Troubleshooting

| Symptom | Cause |
|---|---|
| Next.js ML-backed data returns503 with `ML_SERVICE_CONFIGURATION_ERROR` | Set server-side `ML_BACKEND_URL` to the verified HTTPS origin (no path, credentials, query, fragment or loopback) and set `ML_SERVICE_TOKEN`; redeploy. The public-prefixed URL is ignored. Local development retains `http://localhost:8000`, but still needs the protected endpoint token. |
| Next.js ML-backed data returns502 with `ML_SERVICE_UNAVAILABLE` | Inspect sanitized `reason`/`upstreamStatus`: upstream401 means token mismatch; upstream503 can mean backend token unset; transport/payload failures need backend investigation. Repair the cause and retry; failed loads are not cached as empty results. |
| Direct ML endpoints return503 /401 | Respectively, backend token unset / supplied token mismatch. `/health` remains public and does not verify protected data access. |
| Login fails for username (not email) | Migration `008` not applied. |
| Admin dashboard errors with a recursion message | Migration `007` not applied. |
| Quotes all come from yfinance and are slow | `TWELVE_DATA_API_KEY` unset — expected degradation, not a fault. |
