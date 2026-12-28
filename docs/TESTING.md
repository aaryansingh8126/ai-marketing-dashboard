# Testing

| Suite | Tests | Covers |
| --- | --- | --- |
| `tests/unit.test.ts` | 23 | Formulas, date ranges, budget, creative and automation rules, link safety, encryption, CSV safety |
| `tests/integration.test.ts` | 25 | Imports, Shopify reconciliation, separation of organizations, approvals, guardrails, publishing, AI flow, reports |
| `tests/http.test.ts` | 14 | The production build and the worker: every route's role, foreign origins, sign-in limits, OAuth for all four platforms, approval before sending, downloads |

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

## Shopify reconciliation

The test store has a tax-inclusive order with a discount and a partial refund, a repeat customer, a cancelled order and a test order. The expected net sales are worked out by hand in the test. For your own store: compare one full month in Overview with "Net sales" in Shopify Analytics for the same dates and time zone. Investigate any difference above 1%.

## Before the first real launch

1. Connect a test ad account, or your own account with a very small daily cap.
2. Set the brand to Assisted and turn on "A second person must approve".
3. Publish one paused campaign and compare it in Ads Manager with the preview: budget, targeting, links, tracking.
4. Pause, resume and change its budget from here, and check each change on the platform.
5. Only then raise the cap.
