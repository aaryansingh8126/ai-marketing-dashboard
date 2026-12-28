import type { Row } from "../db";
export interface Creds { accessToken: string; refreshToken?: string; expiresAt?: number; refreshExpiresAt?: number; scopes?: string }
export interface Account { id: string; name: string; currency?: string; timezone?: string; extra?: Row }
export interface Window { since: string; until: string }
export type Level = "campaign" | "ad_set" | "ad";
/** Everything an ad connector returns, keyed by platform IDs. sync.ts maps them to internal IDs. */
export interface AdData {
  account?: Account; campaigns: Row[]; adSets: Row[]; ads: Row[]; creatives: Row[];
  metrics: (Row & { level: Level; ext: string; date: string })[]; breakdowns: Row[]; reach: Row[]; warnings: string[]; raw: { kind: string; id: string; payload: unknown }[];
}
export const emptyAdData = (): AdData => ({ campaigns: [], adSets: [], ads: [], creatives: [], metrics: [], breakdowns: [], reach: [], warnings: [], raw: [] });
export interface NewAd { name: string; primaryText: string; headline: string; description: string; cta: string; url: string; imageUrl?: string; videoId?: string; headlines?: string[]; descriptions?: string[] }
