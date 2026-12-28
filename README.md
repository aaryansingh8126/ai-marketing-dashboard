# AI Marketing Command Center

One place to see sales and ad spend, find leaks, plan budgets, study creatives and launch approved campaigns. Works with Shopify, Meta Ads, Google Ads, Google Analytics 4 and Blinkit reports, for many organizations and brands.

## Try it online

[![Open in GitHub Codespaces](https://github.com/codespaces/badge.svg)](https://codespaces.new/aaryansingh8126/ai-marketing-dashboard?quickstart=1)

Choose **Create codespace** and wait until the terminal shows the address and sign-in (first start: several minutes). It runs on your own GitHub account, with demo data loaded. The address is private to you and works while the codespace is running. This is for testing, not for real customers; for that, see [Deployment](docs/DEPLOYMENT.md).

To start it again later, open it from https://github.com/codespaces. If you lose the sign-in, run `bash .devcontainer/start.sh`.

## Start it with Docker

You need Docker with Compose. Copy `.env.example` to `.env`, fill the "Required" part, then run:

```bash
docker compose up -d --build
```

Open http://localhost:3000 and create your organization. To add the demo workspace (sample data, clearly labelled):

```bash
docker compose run --rm -e DEMO_PASSWORD=choose-a-long-one worker node --import tsx scripts/seed-demo.ts
```

Then sign in as `demo@example.com`. The demo can never publish or connect accounts. Do not seed it on a public server.

## Start it for development

You need Node 22, PostgreSQL 16 and Redis 7. Copy `.env.example` to `.env.local` and fill the "Required" part.

```bash
npm install
```

```bash
set -a; . ./.env.local; set +a; npm run migrate
```

```bash
npm run dev
```

In a second terminal, start the worker. Imports, alerts, reports and automation run there:

```bash
set -a; . ./.env.local; set +a; npm run worker
```

## First steps in the app

1. Create an organization and a brand. New brands are Read-only.
2. Integrations: connect accounts, or import CSV files.
3. Products & Profit: add product costs. Profit and break-even stay hidden until 90% of sales have a cost.
4. Settings: set target ROAS, target CPA and the daily budget cap.
5. Overview, Leak Detection and Budget Planner now show what to do.
6. When you want to make changes from here, switch to Assisted under Safety and approvals.

## Documentation

- [Status and roadmap](docs/STATUS.md): what works, what was tested, what needs access
- [Architecture and database](docs/ARCHITECTURE.md)
- [Integration feasibility and setup](docs/INTEGRATIONS.md)
- [Deployment](docs/DEPLOYMENT.md)
- [Security](docs/SECURITY.md)
- [Testing](docs/TESTING.md)
- [API reference](docs/API.md)
