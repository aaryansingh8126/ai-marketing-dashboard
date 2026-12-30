# System architecture

```mermaid
flowchart LR
  B[Browser] -->|session cookie| W[Next.js web app<br/>pages and /api/v1]
  S[Shopify webhooks] -->|signed| W
  W --> P[(PostgreSQL<br/>row level security)]
  W --> R[(Redis queue)]
  R --> K[Worker]
  K --> P
  K --> X[Shopify, Meta, Google Ads, GA4]
  W --> A[Claude API]
  K --> N[Email, Slack]
```

One codebase, two processes. The web app answers requests and never waits for a platform import. The worker imports data, checks alerts, runs workflows and approved rules, writes reports and checks ad links. Neither keeps state, so several of each can run.

## Choices that differ from the brief

| Brief suggested | Used | Reason |
| --- | --- | --- |
| FastAPI (Python) | TypeScript route table in Next.js | One language for screens, API and worker. Input schemas and metric types are shared, so a figure cannot mean two things |
| Celery | BullMQ on Redis | The equivalent queue for Node: retries, schedules, one job per account at a time |
| shadcn/ui | Own components in `components/ui.tsx` | Same building blocks, no generator step |

## Backend

| Module | Code | Job |
| --- | --- | --- |
| Metrics | `lib/metrics` | Every formula, date ranges and the query behind each number |
| Engines | `lib/engines` | Today, audit, leaks, funnel, classification, budget, store, checkout, offers, page check, full audit, alerts |
| Connectors | `lib/connectors` | One file per platform; shared retries, rate limits and timeouts |
| Imports | `lib/import.ts`, `lib/sync.ts` | CSV, Excel and API imports, all safe to repeat |
| Campaigns | `lib/campaigns` | Spec, checks, approvals, guardrails, publishing |
| Automation | `lib/automation.ts`, `lib/workflows.ts` | Approved ad rules; IF → THEN workflows that never touch an ad account directly |
| AI | `lib/ai`, `lib/agents.ts`, `lib/brand-memory.ts` | Chat, copy, concepts, scoring, 16 agents, brand memory |
| Records | `lib/resources.ts` | Projects, tasks, briefs, copy, offers and more from one definition: form, checks and API together |
| Reports | `lib/reports.ts` | Daily, weekly, monthly; PDF, Excel, CSV |
| Health | `lib/health.ts` | Services, reconciliation, failed jobs |

The API is one route table (`lib/api`): permission, input schema and rate limit per route. [docs/API.md](docs/API.md) is generated from it.

## Frontend

`lib/nav.ts` is the whole navigation; sidebar, tabs and "Jump to" read it. Pages in `app/(app)` are server components that read the database and pass plain data to small client parts. Design rules and wireframes: [docs/UX_DESIGN.md](docs/UX_DESIGN.md).

## Data flow

```mermaid
flowchart LR
  F[API, CSV or Excel] --> V[Check every row] --> T[Tables per brand] --> C[One context per period] --> E[Engines] --> U[Screens, reports, alerts]
  E --> G[AI: receives finished numbers only]
```

- Times are stored in UTC. Days are cut in the brand's time zone.
- `null` means unavailable, zero means measured zero.
- Totals come only from campaign-level rows, so ad sets and ads are never counted again.
- Revenue is Shopify net sales plus imported marketplace sales. Blended ROAS = revenue / ad spend. MER = revenue / all marketing cost.
- CPA = Meta and Google spend / Shopify orders. CAC = the same spend / new customers. Blinkit is left out because its buyers are not visible.
- Profit stays hidden until 90% of sales have a product cost.
- Leak priority out of 100 = severity 35, money at stake 30, confidence 20, urgency 15.

## Sign-in and access

```mermaid
sequenceDiagram
  Browser->>Web: email and password
  Web->>Database: check scrypt hash, count wrong attempts
  Web-->>Browser: HttpOnly session cookie
  Browser->>Web: request
  Web->>Database: session gives user, organization, role
  Web->>Web: check permission, input and origin
  Web->>Database: query with app.org_id set, row level security filters
```

| Role | Read | Export | Data | Work | Create | Campaigns | Approve | Connect | Manage | Billing |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Viewer | ✓ | | | | | | | | | |
| Analyst | ✓ | ✓ | ✓ | ✓ | | | | | | |
| Finance Manager | ✓ | ✓ | ✓ | ✓ | | | | | | ✓ |
| Designer | ✓ | | | ✓ | ✓ | | | | | |
| Creative Strategist | ✓ | ✓ | | ✓ | ✓ | | | | | |
| Performance Marketer | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | | | | |
| Marketing Director | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | |
| Organization Owner | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |

The ninth role, Super Admin, is a flag for the person who runs the server (`npm run operator -- person@example.com`). It changes plan prices and limits, and gives no access to other organizations' data.

## Connecting an account

The browser starts OAuth with a one-time state tied to the user and brand. The callback stores encrypted tokens and queues the first import. After that: every 3 hours, on "Update now", and within minutes of a Shopify webhook. Webhooks only signal "something changed"; the data is always read by the same import code.

## Changing a live ad account

| Mode | What can happen |
| --- | --- |
| Analysis Only (default) | Nothing is sent |
| Approval Required | A person asks, an approver decides, then it is sent |
| Guardrailed Automation | Also: rules that a person approved, inside the limits |

Guardrails run on request and again before sending: mode, step limit, one budget change per 20 hours, daily cap. New Meta campaigns are created paused and switched on last. Every part is saved, so a retry continues instead of duplicating. If a platform does not answer clearly, publishing stops and asks a person to look. Platforms offer no undo; the app shows the earlier value so you can request it again.

## AI

| Agent | Does | Never |
| --- | --- | --- |
| Data Analyst | Checks sources and totals | Fills gaps with estimates |
| Performance Auditor | Audits campaigns, ad sets, ads | Calls a small sample a loser |
| Funnel Analyst | Finds the weakest stage | Compares two different systems |
| Creative Analyst | Reads what works and wears out | Mixes quality with results |
| Creative Strategist | Plans the next tests | Copies a competitor's ad |
| Copywriter | Reviews copy against brand rules | Invents reviews, prices or claims |
| Budget Strategist | Orders budget moves | Goes above the cap or changes budgets |
| CRO Analyst | Turns findings into tests | Edits the store |
| Profitability Analyst | Follows money to contribution | Shows profit without costs |
| Competitor Researcher | Compares public facts you recorded | Claims private figures |
| Campaign Builder | Suggests a structure | Publishes |
| Campaign Validator | Checks before launch (no AI) | Lets a failed check through |
| Campaign Execution | Sends approved changes (no AI) | Acts without approval |
| Reporting | Explains a period | Adds platform claims |
| Project Manager | Finds late and blocked work | Reassigns people |
| Chief Marketing Intelligence | Sets priorities | Overrules the numbers |

Each agent has its own evidence query and a short instruction. The evidence is saved with every run, with or without an AI key. Every brand request includes that brand's memory only. Writing agents save drafts. Tokens are counted against the plan.
