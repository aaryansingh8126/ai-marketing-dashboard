# Growth OS

One place to see what is happening in your business today, why, and what to do next: sales, ads, store, creative, projects and approved campaigns.

![Today page with sample data](docs/screenshots/today.png)
 Works with Shopify, Meta Ads, Google Ads, Google Analytics 4, Google Search Console and Blinkit reports, for many organizations and brands.

## Try it online

[![Open in GitHub Codespaces](https://github.com/codespaces/badge.svg)](https://codespaces.new/aaryansingh8126/ai-marketing-dashboard?quickstart=1)

Choose **Create codespace** and wait until the terminal shows the address and sign-in (first start: several minutes). It runs on your own GitHub account, with demo data loaded. The address is private to you and works while the codespace is running. This is for testing, not for real customers; for that, see [Deployment](DEPLOYMENT_GUIDE.md).

To add your own images and videos, sign in, open **Creative → Uploads** and drop them there.

To start it again later, open it from https://github.com/codespaces. If you lose the sign-in, run `bash .devcontainer/start.sh`.

## Permanent address

With a small Linux server and a domain, one command installs everything with https: see [Deployment](DEPLOYMENT_GUIDE.md).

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

## Update a running copy

In the Codespace or on your server's clone:

```bash
git pull
```

```bash
bash .devcontainer/start.sh
```

If the demo was made by an older version, its new pages are empty. This replaces the demo organization with fresh sample data and leaves your own organizations alone:

```bash
RESET_DEMO=1 bash .devcontainer/start.sh
```

On your own server use `docker compose up -d --build` as the second command. Your data is kept.

## Documentation

- [Getting started](docs/ONBOARDING.md) and [operations manual](docs/OPERATIONS.md)
- [Master plan](PROJECT_MASTER_PLAN.md), [roadmap](DEVELOPMENT_ROADMAP.md), [feature status and task board](FEATURE_STATUS.md), [changelog](CHANGELOG.md)
- [System architecture](SYSTEM_ARCHITECTURE.md), [database schema](DATABASE_SCHEMA.md), [UX and wireframes](docs/UX_DESIGN.md), [API reference](docs/API.md)
- [Integration matrix](API_INTEGRATION_MATRIX.md), [deployment](DEPLOYMENT_GUIDE.md), [security](SECURITY_CHECKLIST.md), [testing](TESTING_REPORT.md)
