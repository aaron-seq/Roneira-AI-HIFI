# Roneira AI HIFI

An open-source workspace for understanding a personal stock portfolio and researching stock forecasts across different trading-session horizons.

For portfolio owners, the goal is to make three questions clear: **What is my portfolio worth? Which holdings are gaining or losing? How has its recorded value changed?** Analysts can inspect model estimates, underlying methods and measured limitations alongside market data.

**Free to use and contribute to. No subscription or license-fee flow is implemented.** The software uses the [MIT license](LICENSE). Market-data permissions and private account data are separate from the software license.

[Architecture](ARCHITECTURE.md) · [Decision records and review queue](docs/adr/README.md) · [Model guide](ml/MODELS.md) · [Contributing](CONTRIBUTING.md) · [Deployment](DEPLOYMENT.md) · [Issues](https://github.com/aaron-seq/Roneira-AI-HIFI/issues) · [Product plan and PRDs](docs/product/README.md) · [Data project](data/README.md)

## What you can do

| Workflow | Available behavior | What the figures mean |
|---|---|---|
| Maintain holdings | Add, edit and remove Indian and US stock positions | Tracking only; no broker orders are placed |
| Understand current value | Per-position and total marked value, cost basis, unrealized profit/loss, allocation and concentration | Totals cover the priced, convertible book; missing quotes, invalid inputs and unavailable FX are disclosed |
| Follow portfolio history | Save server-calculated daily value/cost/P&L captures and inspect a history chart and exact values | Recorded observations from the first capture, one per UTC day and currency. There is no unattended daily capture. Value changes are not cash-flow-adjusted returns. See the [history contract](docs/portfolio-history.md) |
| Understand markets | Regional-index movement, stock movers and market/portfolio insight stories | A configured sample, with provider and exchange-session provenance; overlapping indices do not establish whole-market breadth |
| Research a stock | Compare a selected method and session horizon, features, compatible members and unavailable results | Forecasts are research estimates, not probabilities or assured trading outcomes |
| Monitor and review | Watchlists, in-app price alerts, saved prediction records and account audit events | Alerts require the configured cron workflow; quote freshness depends on the source |

## How the models work

There are six methods: Random Forest, two sequence-artifact slots named `LSTM` and `GAN`, Technical rules, PVD Momentum rules and an equal-weight Ensemble. `LSTM` and `GAN` are API compatibility names. Both are XGBoost regressors, not recurrent or generative neural networks. `GAN` is not an Ensemble member. The [model guide](ml/MODELS.md) describes each method, its training and its limits.

- Horizons count observed trading sessions. The aliases `tomorrow`, `1week`, `1month`, `3month`, `6month`, `1year` and `1year_plus` mean 1, 7, 30, 90, 180, 365 and 400 sessions. They are not calendar conversions.
- The shipped sequence artifacts support only 30 sessions. The stored calendar `target_date` is not a verified exchange-session outcome date.
- Model scores are heuristics, not the probability of a gain. There is no supported claim of 90% accuracy.
- On their held-out data, the shipped 30-session artifacts did worse than predicting no change ([metrics](ml/MODELS.md#shipped-artifact-assessment)).
- The [2026-10-19 study](ml/research/results-2026-10-19.md) tested 7/30/90/180-session candidates on six selected stocks and promoted none. Historical replay is not a prospective or net trading result.
- Load only trusted, reviewed model artifacts. Serialized Python model files can run code when loaded.

## Data rights and project tracking

Quotes, news, raw histories and derived artifacts have their own rights, separate from the MIT license. An API key or free access does not grant display, redistribution or commercial permission. The [market-data PRD](docs/product/market-data-prd.md) lists provider terms. The [hosting PRD](docs/product/open-source-hosting-prd.md) sets the gates for any paid hosting. The [data project](data/README.md) holds dataset metadata, synthetic fixtures and validators; raw provider data stays in ignored local caches.

Current work is tracked in [Milestone M5](https://github.com/aaron-seq/Roneira-AI-HIFI/milestone/5) and [Project #16](https://github.com/users/aaron-seq/projects/16). The [PRDs](docs/product/README.md) and [ADRs](docs/adr/README.md) record requirements and decisions. The [project status](docs/product/PROJECT-STATUS.md) is where to resume work, and the [threat model](docs/security/THREAT-MODEL.md) covers trust boundaries and known security gaps. Issue #189, milestones M1–M4 and the [dated delivery audit](docs/product/delivery-audit-2026-10-21.md) are historical records.

## Architecture & technology stack

Next.js 16/React 19 serves the web app and API routes on Vercel. FastAPI,
scikit-learn and XGBoost run in `ml/`, with Railway/Render deployment recipes.
Supabase provides Auth and private PostgreSQL data under RLS. TanStack Query
handles server data; Zustand handles UI state. See
[Architecture](ARCHITECTURE.md) for the repository layout, flows and trust boundaries and
[Deployment](DEPLOYMENT.md) for actual host URL/token binding and cold-start limits.

## Getting started

Use Node **22.12 or newer**, npm 9 or newer and **Python 3.11**. Python 3.11 matches the tested ML runtime. Docker is needed for local Supabase; a deliberately configured hosted development project is an alternative (see [CONTRIBUTING.md](CONTRIBUTING.md#development-setup)).

```bash
npm ci
python3.11 -m venv .venv
source .venv/bin/activate
python -m pip install -r ml/requirements.txt
cp .env.example .env.local
cp ml/.env.example ml/.env
```

On Windows, create the environment with `py -3.11 -m venv .venv` and activate it with `.venv\Scripts\Activate.ps1`.

Start a local database:

```bash
npx supabase start
npx supabase status
```

`npx supabase start` applies the migrations and the synthetic seed in [supabase/seed.sql](supabase/seed.sql). From `npx supabase status`, copy the API URL into `NEXT_PUBLIC_SUPABASE_URL`, the anon key into `NEXT_PUBLIC_SUPABASE_ANON_KEY` and the service_role key into `SUPABASE_SERVICE_ROLE_KEY` in `.env.local`. Username login needs the service_role key. Never seed a hosted project; hosted migration steps are in [DEPLOYMENT.md](DEPLOYMENT.md#1-supabase).

Generate one token and put the same value in `ML_SERVICE_TOKEN` in both `.env.local` and `ml/.env`:

```bash
python -c "import secrets; print(secrets.token_hex(32))"
```

### Configuration

| Variables | Use |
|---|---|
| `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Browser/server access to the selected Supabase project |
| `SUPABASE_SERVICE_ROLE_KEY` | Server-only operations, including username login, trusted snapshot/audit writes and the alert cron; never expose it to the browser |
| `ML_BACKEND_URL`, `ML_SERVICE_TOKEN` | Server-to-server ML URL and shared token |
| `ML_MODEL_DIR` | Model artifact directory, relative to `ml/` unless absolute |
| `TWELVE_DATA_API_KEY`, `ALPHA_VANTAGE_API_KEY`, `FINNHUB_API_KEY`, `NEWS_API_KEY` | Optional provider access, subject to plan permissions |
| `UPSTASH_REDIS_URL`, `UPSTASH_REDIS_TOKEN` | Shared rate limits; the fallback is per process |
| `CRON_SECRET` | Authenticated scheduled price-alert evaluation |
| `ADMIN_*` | Explicit admin maintenance, not ordinary startup |

The ML service returns 503 on protected endpoints when `ML_SERVICE_TOKEN` is unset and 401 when the token does not match. Provider keys can remain absent for supported personal-research fallback workflows. Keep secrets out of Git; use secure deployment/environment settings.

Run the two services from the repository root:

```bash
# Terminal 1
npm run dev

# Terminal 2
source .venv/bin/activate
npm run ml:dev
```

The web app runs at http://localhost:3000 and the ML service at http://localhost:8000. Sign in on `/login` with a username from the test-account list at the top of `supabase/seed.sql`. The ML health endpoint is `/health`; its OpenAPI interface is `/docs`. A healthy process alone does not establish provider access, fresh quotes, valid hosted auth or model accuracy. For common errors, see [Troubleshooting](DEPLOYMENT.md#troubleshooting).

## Training and testing

Offline fitting is separate from application startup. Train candidate artifacts into an isolated output directory so experimenting with another horizon cannot overwrite the shipped 30-session bundle:

```bash
(
  cd ml
  ML_MODEL_DIR=.cache/candidates/h30 ../.venv/bin/python train_models.py \
    --backend gradient-boost --models all --period 10y --horizon 30
)
```

A successful fit is not a deployment approval. Inspect held-out errors, baseline skill, coverage and data provenance, then evaluate the served method on untouched periods. Keep raw downloads out of commits and retain only rights-compatible code/configs/results. See [ml/MODELS.md](ml/MODELS.md) for reproducible evaluation commands and the current research protocol.

Run validation from the repository root:

```bash
npm run lint
npm run type-check
npm run test:web
npm run build
source .venv/bin/activate
OMP_NUM_THREADS=2 OPENBLAS_NUM_THREADS=2 MKL_NUM_THREADS=2 python -m pytest ml/tests -q
npm run test:data
```

SQL regression instructions are in [supabase/tests/README.md](supabase/tests/README.md). Model tests use controlled fixtures; real-provider research runs and disposable Auth/RLS/browser integration are separate checks. The pre-commit hook is described in [CONTRIBUTING.md](CONTRIBUTING.md#commit-guidelines).

## Contributing and known limits

Start with [CONTRIBUTING.md](CONTRIBUTING.md) and the [issue tracker](https://github.com/aaron-seq/Roneira-AI-HIFI/issues). Changes should include focused financial/security regressions and reproducible evidence. Never submit credentials, private portfolios or provider data without redistribution rights. Do not improve reported accuracy by excluding hard outcomes, shuffling temporal splits or tuning on the final test period.

Not implemented: transaction-aware accounting and attribution, exchange-session forecast dates, an account erasure/retention policy, risk budgeting, calibrated probabilities, reliable prediction intervals and automated portfolio management. The earlier follow-up issues ([#147](https://github.com/aaron-seq/Roneira-AI-HIFI/issues/147), [#157](https://github.com/aaron-seq/Roneira-AI-HIFI/issues/157), [#196](https://github.com/aaron-seq/Roneira-AI-HIFI/issues/196), [#149](https://github.com/aaron-seq/Roneira-AI-HIFI/issues/149)) were archived on 2026-10-27. The [reliability review](docs/reviews/2026-10-20-reliability.md) records the public-query recovery, rule-failure, Redis and audit-write refinements.

[Architecture](ARCHITECTURE.md), [deployment guidance](DEPLOYMENT.md), [model behavior](ml/MODELS.md), [data-story calculations](docs/data-stories-2026-10-13.md) and [ADRs](docs/adr) provide deeper context. Published screenshots and research numbers describe their recorded dates, rather than a live service guarantee.
