import { writeFileSync } from "node:fs";
import pg from "pg";
/** Writes DATABASE_SCHEMA.md from a migrated database, so the document cannot drift from the migrations. */
const GROUPS: [string, string][] = [
  ["Accounts and access", "organizations users roles role_permissions memberships invitations auth_sessions password_resets login_challenges plans brands"], ["Brand memory and customers", "brand_profiles personas offers"],
  ["Connections and imports", "integrations oauth_states stores ad_accounts sync_logs webhook_deliveries import_files import_sources media_uploads creative_files creative_file_chunks privacy_requests raw_records"], ["Advertising", "campaigns ad_sets ads creatives creative_assets daily_ad_metrics ad_metric_breakdowns reach_windows entity_snapshots"],
  ["Store", "product_catalog product_variants inventory customers orders order_items payment_transactions abandoned_checkouts attribution_records marketplace_sales"], ["Site and search", "sessions funnel_events page_audits experiments seo_keywords search_performance item_performance content_items"],
  ["Money", "product_costs marketing_costs"], ["Creative production", "creative_briefs copy_library"], ["Competitors", "competitors competitor_snapshots competitor_ads"],
  ["Decisions and execution", "campaign_recommendations campaign_proposals optimization_actions approvals automation_rules workflows workflow_runs"], ["Work", "projects milestones tasks project_links comments"],
  ["Insight and records", "alerts notification_channels reports audit_runs agent_runs ai_analysis_history audit_logs"],
];
const ER: [string, string][] = [
  ["Accounts, brands and connections", "organizations>memberships:has users>memberships:joins roles>role_permissions:allows plans>organizations:limits organizations>brands:owns brands>integrations:connects integrations>ad_accounts:gives integrations>stores:gives integrations>sync_logs:records brands>import_files:receives"],
  ["Advertising", "brands>campaigns:runs campaigns>ad_sets:contains ad_sets>ads:contains creatives>ads:shown_in campaigns>daily_ad_metrics:measured_by campaigns>ad_metric_breakdowns:split_by campaigns>optimization_actions:changed_by optimization_actions>approvals:decided_by campaign_proposals>approvals:decided_by"],
  ["Store", "brands>orders:sells customers>orders:places orders>order_items:contains orders>payment_transactions:paid_by orders>attribution_records:came_from product_catalog>product_variants:has product_variants>inventory:stocked_as product_variants>order_items:sold_as"],
  ["Work and creative", "projects>milestones:has projects>tasks:has tasks>tasks:waits_for projects>project_links:links tasks>comments:discussed_in brands>creative_briefs:plans ads>creative_briefs:result_of competitors>competitor_ads:runs competitors>competitor_snapshots:seen_in workflows>workflow_runs:logs"],
];
const db = new pg.Client({ connectionString: process.env.DATABASE_URL }); await db.connect(); const q = async (s: string) => (await db.query(s)).rows;
const cols = await q("select c.table_name t,c.column_name c,c.is_nullable='NO' and c.column_default is null req from information_schema.columns c join information_schema.tables x using(table_schema,table_name) where c.table_schema='public' and x.table_type='BASE TABLE' and c.table_name<>'schema_migrations' order by 1,c.ordinal_position");
const keys = await q("select conrelid::regclass::text t, confrelid::regclass::text r, contype::text k, string_agg(a.attname,', ' order by array_position(conkey,a.attnum)) c from pg_constraint join pg_attribute a on a.attrelid=conrelid and a.attnum=any(conkey) where contype in ('p','u','f') and connamespace='public'::regnamespace group by pg_constraint.oid order by 1,4"); await db.end();
const tables = [...new Set(cols.map((x) => x.t as string))], named = GROUPS.flatMap(([, t]) => t.split(" ")), odd = [...tables.filter((t) => !named.includes(t)), ...named.filter((t) => !tables.includes(t))]; if (odd.length) throw new Error(`Put these tables in a group: ${odd.join(", ")}`);
let out = `# Database schema

PostgreSQL 16, ${tables.length} tables plus the migration list. Migrations are in \`db/migrations\` and only go forward. This file is written by \`npm run docs:schema\`; do not edit it by hand.

## Rules

- Every table with \`org_id\` has forced row level security. The app connects as a normal role and sets \`app.org_id\` for each transaction. Without it, queries return nothing.
- Records also carry \`brand_id\`. Newer tables use a combined key (\`brand_id\`, \`org_id\`), so a record cannot be attached to another organization's brand.
- Imports use natural keys (platform id, date), so importing twice changes nothing.
- A metric that a platform does not report is \`null\`, never 0.
- Work records use \`deleted_at\`: removed from the app, kept in the database. \`audit_logs\` refuses edits and deletions.
- Money is \`numeric\` in the brand's currency. Times are UTC; \`date\` columns are days in the brand's time zone.

## Relations

`;
for (const [title, list] of ER) out += `### ${title}\n\n\`\`\`mermaid\nerDiagram\n${list.split(" ").map((e) => { const [a, r] = e.split(">"), [b, l] = r.split(":"); return `  ${a} ||--o{ ${b} : "${l.replaceAll("_", " ")}"`; }).join("\n")}\n\`\`\`\n\n`;
out += "## Tables\n\n`*` marks a column that must be given.\n";
for (const [title, list] of GROUPS) out += `\n### ${title}\n\n| Table | Columns | Unique by | Points to |\n| --- | --- | --- | --- |\n${list.split(" ").map((t) => { const k = keys.filter((x) => x.t === t); return `| \`${t}\` | ${cols.filter((x) => x.t === t).map((x) => x.c + (x.req ? "*" : "")).join(", ")} | ${k.filter((x) => x.k !== "f").map((x) => x.c).join("; ")} | ${[...new Set(k.filter((x) => x.k === "f").map((x) => x.r))].join(", ") || "nothing"} |`; }).join("\n")}\n`;
writeFileSync("DATABASE_SCHEMA.md", out); console.log(tables.length, "tables");
