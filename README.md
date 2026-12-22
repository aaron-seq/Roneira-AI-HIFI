# Roneira AI HIFI

[![CI](https://github.com/aaron-seq/Roneira-AI-HIFI/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/aaron-seq/Roneira-AI-HIFI/actions/workflows/ci.yml)

Track your Indian and US stocks in one portfolio, and research price forecasts that show how they were made and where they fall short.

**[Open the app](https://roneira-ai-hifi.vercel.app)** · [Run it locally](#getting-started) · [How the models work](#how-the-models-work) · [Contribute](CONTRIBUTING.md)

![Portfolio page showing total value, unrealized profit, today's change, and a 60-day chart of value against cost](docs/images/portfolio.jpg)

*Sample data. Prices are invented.*

Roneira is free and open source under the [MIT license](LICENSE). It tracks holdings but never places orders, and nothing it shows is investment advice.

## What you can do

| Task | What you get |
|---|---|
| Track holdings | Add, edit and remove Indian and US positions |
| See what they are worth | Value, cost, unrealized profit and loss, sector allocation and concentration, in INR or USD. A holding without a usable price or exchange rate, or priced in a different currency from its exchange, is left out of the total and named |
| Follow the total over time | One saved value per day that you open the portfolio. Deposits and withdrawals are not removed, so a change in value is not a return ([how history works](docs/portfolio-history.md)) |
| Watch markets | Indian, US and European indices, top movers among a fixed list of stocks, commodities, currencies, a stock screener, and headlines tagged by keyword |
| Research a forecast | Compare six methods over 1 to 400 trading sessions, with the inputs, the methods that were unavailable, and the known limits |
| Get alerts | A watchlist with in-app price alerts. A self-hosted copy needs the [scheduled job](DEPLOYMENT.md) for these |
| Review your activity | A log of sign-ins and changes to your account that cannot be edited |

![Holdings table with quantity, average price, latest price, and profit or loss for six stocks, above a sector allocation bar](docs/images/holdings.jpg)

*Sample data. Prices are invented.*

## How the models work

There are six methods: Random Forest, LSTM, GAN, Technical rules, PVD Momentum rules, and an Ensemble of the others except GAN. The [model guide](ml/MODELS.md) describes each one.

- **They have not shown an edge.** On held-out data, the shipped 30-session models did worse than predicting no change ([results](ml/MODELS.md#shipped-artifact-assessment)). A [later study](ml/research/results-2026-10-19.md) of six stocks did not find a model worth promoting either.
- **LSTM and GAN are old names.** Both are gradient-boosted regressors (XGBoost), not neural networks.
- **A model score is a heuristic**, not the probability of a gain.
- **Horizons count trading sessions**, not calendar days. The LSTM and GAN models support only 30 sessions.
- **Load only model files you trust.** Serialized Python models can run code when loaded.

## How it is built

Next.js 16 and React 19 serve the web app and its API routes. A FastAPI service in `ml/` runs the models. Supabase provides sign-in and a Postgres database in which each user can read only their own private records. [Architecture](ARCHITECTURE.md) covers the repository layout, data flow and trust boundaries.

## Getting started

Use Node **22.12 or newer**, npm 9 or newer and **Python 3.11**. Python 3.11 matches the tested ML runtime. Docker is needed for local Supabase; a deliberately configured hosted development project is an alternative (see [CONTRIBUTING.md](CONTRIBUTING.md#development-setup)).

```bash
git clone https://github.com/aaron-seq/Roneira-AI-HIFI.git
cd Roneira-AI-HIFI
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

New here? Pick a [good first issue](https://github.com/aaron-seq/Roneira-AI-HIFI/issues?q=is%3Aissue+is%3Aopen+label%3A%22good+first+issue%22) and read [CONTRIBUTING.md](CONTRIBUTING.md). Current work is in [Milestone M5](https://github.com/aaron-seq/Roneira-AI-HIFI/milestone/5) and the [project status](docs/product/PROJECT-STATUS.md). The [product plan](docs/product/README.md) and [decision records](docs/adr/README.md) explain what is planned and why.

**Not implemented:** realized gains and other transaction accounting, forecast dates tied to exchange calendars, an account-deletion and retention policy, risk budgeting, calibrated probabilities, prediction intervals and automated portfolio management.

**Data rights:** the MIT license covers the code. Quotes, news and price histories belong to their providers, and an API key does not grant the right to redistribute them. See the [market-data requirements](docs/product/market-data-prd.md) and the [data project](data/README.md). Never submit credentials, private portfolios or restricted provider data.

**Security:** the [threat model](docs/security/THREAT-MODEL.md) lists known gaps. Do not report a vulnerability in a public issue; ask the repository owner for a private route.

More detail: [deployment](DEPLOYMENT.md), [how market and portfolio insights are calculated](docs/data-stories-2026-10-13.md), [reliability review](docs/reviews/2026-10-20-reliability.md).
