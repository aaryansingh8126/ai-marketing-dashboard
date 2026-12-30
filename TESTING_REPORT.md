# Testing report

Last full run: 30 December 2026, 99 of 99 passed.

| Suite | Tests | Covers |
| --- | --- | --- |
| `tests/unit.test.ts` | 28 | Two-factor codes against the published examples, formulas, date ranges, budget, creative and automation rules, link safety, encryption, CSV safety |
| `tests/integration.test.ts` | 45 | Team files, Search Console, product interest, scheduled files, uploads, privacy requests, imports, Shopify reconciliation, separation of organizations, approvals, guardrails, publishing, AI flow, reports, store, checkout, offers, scenarios, full audit, workflows, page check, Excel files, brand templates, banned claims |
| `tests/http.test.ts` | 26 | The production build and the worker: team files, password reset, two-factor sign-in, uploads, every route's role, foreign origins, sign-in limits, OAuth for all five platforms, approval before sending, downloads, records, creative approval, webhooks, plan editing |

Platforms are replaced by local stand-ins in `tests/mock-platforms.ts`. They record every write, so tests check exactly what would be sent. **No test calls a real ad account, store or AI model.**

## Run them

Use empty databases: these suites delete everything in the database they are given. Each needs a normal, non-superuser role that owns the database.

```bash
npm run typecheck
```

```bash
TEST_DATABASE_URL=postgres://amcc:amcc@localhost:5432/amcc_test npx vitest run tests/unit.test.ts tests/integration.test.ts
```

The third suite clears the Redis database it is given, so do not point it at a shared one:

```bash
npm run build
```

```bash
HTTP_TEST_DATABASE_URL=postgres://amcc:amcc@localhost:5432/amcc_http HTTP_TEST_REDIS_URL=redis://localhost:6379/9 npx vitest run tests/http.test.ts
```

Without those variables the database suites are skipped.

## Acceptance questions

| Question | Answer |
| --- | --- |
| Can one organization see another's data? | No. Tested on every brand route and in the database |
| Is a purchase counted twice when two platforms claim it? | No. Tested |
| Does a missing figure become zero? | No. Tested, including a brand with no data |
| Can a campaign launch without approval? | No. Tested |
| Can a retry create a second campaign? | No. Tested |
| Can automation go over its limits? | No. Tested |
| Do totals match a real Shopify store? | **Not known yet.** Needs a real store |
| Do reset emails arrive? | **Not known yet.** Tested with a local mail server only |
| Are AI answers good? | **Not known yet.** Needs a key |

In the browser, every screen was opened on desktop and phone width, and these flows were clicked through with a new account: sign-up, brand template, import with column matching, duplicate file, tasks, test matrix, copy warning, offer, automation, full audit, agent, brand memory, page check, "Jump to", two-factor setup and sign-in, password change, a refused file address.

## Shopify reconciliation

The test store has a tax-inclusive order with a discount and a partial refund, a repeat customer, a cancelled order and a test order. The expected net sales are worked out by hand in the test. For your own store: compare one full month in Performance with "Net sales" in Shopify Analytics for the same dates and time zone. Investigate any difference above 1%.

## Before the first real launch

1. Connect a test ad account, or your own account with a very small daily cap.
2. Set the brand to Approval Required and turn on "A second person must approve".
3. Publish one paused campaign and compare it in Ads Manager with the preview: budget, targeting, links, tracking.
4. Pause, resume and change its budget from here, and check each change on the platform.
5. Only then raise the cap.
