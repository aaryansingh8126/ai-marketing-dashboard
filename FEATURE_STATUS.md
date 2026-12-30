# Feature status and task board

**Completed** means it works fully inside this app with nothing external needed. **Testing** means built and passing tests against stand-ins, but not yet proven with a real account, real data or a real AI key. No module that depends on a platform is called completed.

## The 30 modules

| # | Module | Status | What works | What is missing or unproven |
| --- | --- | --- | --- | --- |
| 1 | Executive dashboard | Testing | Today page, KPI cards with their source, date ranges, charts, ranked actions, written summary from real figures | Your data |
| 2 | Integrations and data | Testing | Five connections, Shopify webhooks, CSV and Excel import by hand or on a schedule, with column matching, duplicate check, history, reconciliation | Real accounts |
| 3 | Cross-platform analytics | Testing | Platforms side by side, claims kept apart, unattributed sales labelled | Your data |
| 4 | Campaign intelligence | Testing | Seven labels, possible waste, sorting, reasons | Your data |
| 5 | Ad sets and audiences | Testing | Results by ad set, age, gender, region, device, placement where the platform reports it | Your data |
| 6 | Creative intelligence | Testing | Uploads for images and video, library with results, 100-point score, lists, fatigue, patterns only with enough evidence | AI key for visual analysis |
| 7 | Production studio | Testing | Briefs through all stages, 60-creative matrix with a hypothesis each | AI key for ideas. The app writes briefs; it does not make finished images or video |
| 8 | Copywriting | Testing | Library, length and claim checks, approval | AI key for writing |
| 9 | Full funnel | Testing | Awareness, consideration and purchase stages | Your data |
| 10 | Leak detection | Testing | Report with cause, evidence, action and priority score | Your data |
| 11 | Store intelligence | Testing | Lifetime value, cohorts, repeat rate, products bought together, products with many views and few carts | Your data |
| 12 | Checkout and payments | Testing | Completion, payment success by gateway, failure reasons | Payments that fail before an order exists are not shared by Shopify |
| 13 | Website tests | Testing | Page check, experiments with one metric | Reads HTML only; it does not judge design or measure phone speed |
| 14 | Budget and scaling | Testing | Three scenarios inside the cap | Your data |
| 15 | Profit | Testing | Product costs, contribution, break-even, calculator | Your costs |
| 16 | Competitors | Testing | Public page changes, ads you record | Reading Meta Ad Library automatically is not built |
| 17 | SEO, AEO, GEO | Testing | Keywords, content plan, search results from Search Console or a file | A real property. Tracking of AI answers is not built |
| 18 | Campaign builder | Testing | 1 to 60 ads, checks, image and video upload, approval, Meta and Google Search | A test ad account |
| 19 | Optimization agent | Testing | Daily checks, approved rules, limits, log, emergency stop | A test ad account |
| 20 | Automation builder | Testing | Seven triggers, five actions, run log | It is a form, not a drag-and-drop canvas |
| 21 | AI analyst chat | Testing | Read-only tools, links to the figures used | AI key |
| 22 | Reports | Testing | Daily, weekly, monthly in PDF, Excel, CSV | Real email and Slack delivery |
| 23 | Projects | Completed | Board, list, calendar, timeline, dependencies, comments, history | |
| 24 | Brand memory | Testing | Voice, claims, palette, rules; used in every AI request | AI key |
| 25 | Personas and customers | Testing | Personas with evidence, new and returning customers | Your data |
| 26 | Offers | Completed | Contribution after ads for discounts, bundles, BOGO, gifts, thresholds | |
| 27 | Products and stock | Testing | Days of cover, ad spend on products that run out | Your data |
| 28 | Team, roles, approvals | Completed | Nine roles, permissions, approvals, activity log, two-factor sign-in, password reset | |
| 29 | Plans and clients | Testing | Four plans, limits, editable prices, brands per client | Payment provider not connected |
| 30 | System health | Testing | Services, data checks, failed jobs, retry | Outside uptime monitor |

## Task board

Owner "You" means only the account holder can do it. "Developer" means it is code.

### Not started

| ID | Module | Description | Depends on | Priority | Owner | Accepted when | Test status |
| --- | --- | --- | --- | --- | --- | --- | --- |
| G-01 | 2 | Connect one real Shopify store | G-20 | High | You | One month matches Shopify net sales within 1% | Not run |
| G-02 | 18 | Publish one paused campaign in a test account | G-21 | High | You | Ads Manager matches the preview | Not run |
| G-04 | 29 | Payment provider | Provider choice | Medium | Developer | A paid invoice changes the plan by itself | None |
| G-10 | 16 | Meta Ad Library reading | Meta identity check | Low | Developer | Public ads appear without typing | None |
| G-11 | 30 | Outside security test | G-01 | High | You | No open high-risk finding | None |

### Testing

| ID | Module | Description | Depends on | Priority | Owner | Accepted when | Test status |
| --- | --- | --- | --- | --- | --- | --- | --- |
| G-03 | 28 | Password reset by email and two-factor sign-in | Email | High | Developer | A user can recover access and add a second factor | Automated and in the browser. Not run with a real mailbox |
| G-05 | 2 | Shopify privacy webhooks | G-01 | Medium | Developer | Shopify's app review accepts them | Passes with signed test messages |
| G-06 | 17 | Direct Search Console connection | G-22 | Medium | Developer | Clicks match Search Console for a week | Passes against stand-ins |
| G-07 | 2 | Scheduled file import | None | Medium | Developer | A file at an address is imported daily | Automated. Not run with a real file address |
| G-08 | 18 | Image and video upload | G-02 | Medium | Developer | A new image becomes a Meta ad | Passes against stand-ins |
| G-09 | 2 | GA4 item reports | G-22 | Low | Developer | Product views match GA4 | Passes against stand-ins |
| G-12 | 2 | Shopify, Meta, Google Ads and GA4 imports | G-20 to G-22 | High | Developer | G-01 passes and ad spend matches each platform | Passes against stand-ins |
| G-13 | 18, 19 | Approved changes and rules | G-02 | High | Developer | Every change matches Ads Manager | Passes against stand-ins |
| G-14 | 6, 7, 8, 21 | AI features | G-23 | High | Developer | 20 real answers checked against the data | Passes with a stand-in model |
| G-15 | 1 to 17, 27 | Analysis on real data | G-01 | High | Developer | A marketer agrees with the top five findings | Formulas and rules pass |
| G-16 | 22 | Email and Slack delivery | Mail account | Medium | Developer | A daily report arrives in both | Not run for real |

### Blocked

| ID | Module | Description | Depends on | Priority | Owner | Accepted when | Test status |
| --- | --- | --- | --- | --- | --- | --- | --- |
| G-20 | 2 | Shopify app with customer data access | None | High | You | Keys are in `.env` | |
| G-21 | 2 | Meta app, app review, business verification | Meta | High | You | `ads_management` is approved | |
| G-22 | 2 | Google Cloud project with Ads API access | Google | High | You | Explorer access or higher | |
| G-23 | 21 | Anthropic API key | Anthropic | High | You | Key is in `.env` | |
| G-24 | 2 | Blinkit data by API | Blinkit | Low | You | Blinkit confirms partner access | Import works meanwhile |

### In progress

None.

### Completed

| ID | Module | Description | Depends on | Priority | Owner | Accepted when | Test status |
| --- | --- | --- | --- | --- | --- | --- | --- |
| G-30 | 28 | Separation of organizations | None | High | Developer | Another organization gets 404 on every brand route | Automated |
| G-31 | 28 | Roles and permissions | G-30 | High | Developer | Every route refuses a role without the permission | Automated |
| G-32 | 2 | CSV and Excel import | G-30 | High | Developer | Bad rows are named, nothing is counted twice | Automated and in the browser |
| G-33 | 23 | Projects and tasks | G-31 | Medium | Developer | A blocked task cannot start | Automated and in the browser |
| G-34 | 26 | Offer calculator | None | Medium | Developer | Results match a hand calculation | Automated |
| G-35 | all | Screens on desktop and phone | None | High | Developer | No error, no sideways scrolling | Browser crawl |
