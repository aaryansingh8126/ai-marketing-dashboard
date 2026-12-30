import { z } from "zod";
const Ad = z.object({ name: z.string().min(1).max(200), angle: z.string().max(200).default(""), hook: z.string().max(500).default(""), primaryText: z.string().max(3000).default(""), headline: z.string().max(255).default(""), description: z.string().max(255).default(""),
  cta: z.enum(["SHOP_NOW", "LEARN_MORE", "SIGN_UP", "GET_OFFER", "ORDER_NOW", "CONTACT_US"]).default("SHOP_NOW"), url: z.string().max(2000), utm: z.string().max(1000), imageUrl: z.string().max(2000).default(""), /** Set when the image was uploaded here. Belongs to one ad account. */ imageHash: z.string().max(100).default(""), videoId: z.string().max(50).default(""),
  headlines: z.array(z.string().max(100)).max(15).default([]), descriptions: z.array(z.string().max(200)).max(4).default([]), visualBrief: z.string().max(2000).default("") });
export const Spec = z.object({
  platform: z.enum(["meta", "google", "blinkit"]), name: z.string().min(3).max(200), objective: z.enum(["Awareness", "Traffic", "Engagement", "Leads", "Sales", "App promotion"]), funnel: z.enum(["TOFU", "MOFU", "BOFU"]),
  persona: z.string().max(300).default(""), productId: z.string().uuid().nullable().default(null), product: z.string().max(300).default(""), offer: z.string().max(500).default(""), url: z.string().max(2000),
  dailyBudget: z.number().positive().max(1e8), integrationId: z.string().uuid().nullable().default(null), pageId: z.string().max(50).default(""), pixelId: z.string().max(50).default(""),
  countries: z.array(z.string().regex(/^[A-Z]{2}$/)).max(25).default(["IN"]), geoTargetIds: z.array(z.string().regex(/^\d+$/)).max(50).default(["2356"]), ageMin: z.number().int().min(18).max(65).default(18), ageMax: z.number().int().min(18).max(65).default(65), gender: z.enum(["all", "female", "male"]).default("all"),
  audienceIds: z.array(z.string().regex(/^\d+$/)).max(20).default([]), placements: z.array(z.enum(["facebook", "instagram", "messenger", "audience_network"])).default([]), advantageAudience: z.boolean().default(false), specialAdCategories: z.array(z.enum(["HOUSING", "EMPLOYMENT", "FINANCIAL_PRODUCTS_SERVICES", "ISSUES_ELECTIONS_POLITICS"])).default([]),
  keywords: z.array(z.object({ text: z.string().min(1).max(80), match: z.enum(["EXACT", "PHRASE", "BROAD"]) })).max(200).default([]), ads: z.array(Ad).max(60).default([]), rationale: z.string().max(5000).default(""), ref: z.string().max(40).default(""),
});
export type CampaignSpec = z.infer<typeof Spec>;
export { utm } from "./utm";
