import { audit, withOrg } from "./db";
import { AppError } from "./errors";
import { credentials } from "./sync";
import { metaUploadImage, metaUploadVideo, metaVideo } from "./connectors/meta";

export const MAX_IMAGE = 30_000_000, MAX_VIDEO = 100_000_000;
/** Judged by the first bytes, because a name or a declared type proves nothing. */
export function sniff(b: Buffer): { kind: "image" | "video"; ext: string } | null {
  if (b.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]))) return { kind: "image", ext: "jpg" };
  if (b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return { kind: "image", ext: "png" };
  if (b.subarray(4, 8).toString("latin1") === "ftyp" && !/^(avi|hei|mif|M4A)/.test(b.subarray(8, 12).toString("latin1"))) return { kind: "video", ext: b.subarray(8, 10).toString("latin1") === "qt" ? "mov" : "mp4" };
  return null;
}
export const checkSize = (kind: "image" | "video", n: number) => { if (n > (kind === "image" ? MAX_IMAGE : MAX_VIDEO)) throw new AppError(kind === "image" ? "The image is over 30 MB." : "The video is over 100 MB. Compress it, or upload it in Ads Manager and paste its ID.", 413); };
/** Puts a file in the ad account's own library. Nothing is shown to anyone until a campaign that uses it is approved. */
export async function uploadMedia(orgId: string, integrationId: string, b: Buffer, name: string, who: { userId: string; email: string; isDemo: boolean }) {
  if (who.isDemo) throw new AppError("Demo workspace: files are never sent to an ad platform.", 409);
  const t = sniff(b); if (!t) throw new AppError("Use a JPG or PNG image, or an MP4 or MOV video.", 422);
  checkSize(t.kind, b.length);
  const mode = await withOrg(orgId, (q) => q.one("select b.mode,i.platform from integrations i join brands b on b.id=i.brand_id where i.id=$1 and i.method='oauth'", [integrationId])); if (!mode) throw new AppError("Ad account not found", 404);
  if (mode.platform !== "meta") throw new AppError("Files can only be uploaded to Meta ad accounts.", 409);
  if (mode.mode === "read_only") throw new AppError("This brand is in Analysis Only mode, so nothing in the ad account may change. Change it under Settings, Safety and approvals.", 409);
  const { creds, integration: i } = await credentials(orgId, integrationId), clean = `${name.replace(/\.[^.]*$/, "").replace(/[^\w -]+/g, "_").slice(0, 80) || "ad"}.${t.ext}`;
  const r = await (t.kind === "image" ? metaUploadImage : metaUploadVideo)(creds, i.config.account.id, b, clean);
  return withOrg(orgId, async (q) => {
    await q("insert into media_uploads(org_id,brand_id,integration_id,kind,external_id,url,name,bytes,created_by) values($1,$2,$3,$4,$5,$6,$7,$8,$9) on conflict (integration_id,kind,external_id) do update set url=excluded.url,name=excluded.name", [orgId, i.brand_id, i.id, t.kind, r.id, r.url, clean, b.length, who.userId]);
    await audit(q, { userId: who.userId, actor: who.email, action: "media.uploaded", type: "integration", id: i.id, detail: { kind: t.kind, name: clean, id: r.id } }); return { kind: t.kind, name: clean, ...r };
  });
}
/** Meta prepares a video for some minutes. The thumbnail appears when it is ready. */
export async function videoStatus(orgId: string, integrationId: string, videoId: string) {
  if (!(await withOrg(orgId, (q) => q.one("select 1 from media_uploads where integration_id=$1 and kind='video' and external_id=$2", [integrationId, videoId])))) throw new AppError("Video not found", 404);
  const { creds } = await credentials(orgId, integrationId), v = await metaVideo(creds, videoId);
  if (v.thumbnail) await withOrg(orgId, (q) => q("update media_uploads set url=$3 where integration_id=$1 and kind='video' and external_id=$2", [integrationId, videoId, v.thumbnail])); return v;
}
