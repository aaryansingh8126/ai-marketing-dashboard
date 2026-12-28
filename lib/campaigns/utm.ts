const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "").slice(0, 80);
export const utm = (platform: string, campaign: string, ad: string) => new URLSearchParams({ utm_source: platform === "meta" ? "facebook" : platform, utm_medium: platform === "google" ? "cpc" : "paid", utm_campaign: slug(campaign), utm_content: slug(ad) }).toString();
