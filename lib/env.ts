import { z } from "zod";

const opt = z.string().optional().transform((v) => v || undefined);
const schema = z.object({
  DATABASE_URL: z.string().min(1),
  MIGRATION_DATABASE_URL: opt,
  REDIS_URL: z.string().default("redis://localhost:6379"),
  APP_URL: z.string().url().default("http://localhost:3000"),
  /** Only for a host whose proxy rewrites Origin, such as GitHub Codespaces. Comma separated. */
  PROXY_ORIGINS: opt,
  ENCRYPTION_KEY: z.string().refine((v) => Buffer.from(v, "base64").length === 32, "must be 32 bytes, base64 encoded (openssl rand -base64 32)"),
  ANTHROPIC_API_KEY: opt,
  ANTHROPIC_MODEL: z.string().default("claude-opus-5-6"),
  META_APP_ID: opt, META_APP_SECRET: opt,
  META_API_VERSION: z.string().default("v27.0"),
  META_GRAPH_URL: z.string().default("https://graph.facebook.com"),
  GOOGLE_CLIENT_ID: opt, GOOGLE_CLIENT_SECRET: opt,
  GOOGLE_ADS_DEVELOPER_TOKEN: opt,
  GOOGLE_ADS_API_VERSION: z.string().default("v26"),
  GOOGLE_ADS_URL: z.string().default("https://googleads.googleapis.com"),
  GOOGLE_TOKEN_URL: z.string().default("https://oauth2.googleapis.com/token"),
  GA4_DATA_URL: z.string().default("https://analyticsdata.googleapis.com"),
  GA4_ADMIN_URL: z.string().default("https://analyticsadmin.googleapis.com"),
  SEARCH_CONSOLE_URL: z.string().default("https://www.googleapis.com"),
  SHOPIFY_API_KEY: opt, SHOPIFY_API_SECRET: opt,
  SHOPIFY_API_VERSION: z.string().default("2026-10"),
  SHOPIFY_SCOPES: z.string().default("read_orders,read_products,read_customers,read_inventory"),
  SHOPIFY_URL_OVERRIDE: opt,
  /** Images and videos kept per organization. They live in the database and in its backups. */
  CREATIVE_STORAGE_GB: z.coerce.number().positive().default(2),
  SMTP_URL: opt, MAIL_FROM: opt,
});
type Env = z.infer<typeof schema>;
let cached: Env | undefined;
/** Parsed lazily so `next build` does not need runtime secrets. */
export function env(): Env {
  if (!cached) {
    const r = schema.safeParse(process.env);
    if (!r.success) throw new Error("Invalid environment: " + r.error.issues.map((i) => `${i.path.join(".")} ${i.message}`).join("; "));
    cached = r.data;
  }
  return cached;
}
