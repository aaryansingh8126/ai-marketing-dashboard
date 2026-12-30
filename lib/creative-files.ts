import { createHash } from "node:crypto";
import { audit, withOrg, type Row } from "./db";
import { env } from "./env";
import { AppError } from "./errors";
import { checkSize, sniff, uploadMedia } from "./media";

export const CHUNK = 2_000_000;
const MIME: Record<string, string> = { jpg: "image/jpeg", png: "image/png", mp4: "video/mp4", mov: "video/quicktime" };
type Who = { userId: string; email: string; isDemo: boolean };
const cleanName = (s: string) => s.replace(/[\u0000-\u001f\u007f]/g, "").trim().slice(0, 120);

/** Keeps a file for the team. The same file twice gives the first one back. */
export async function saveFile(orgId: string, brandId: string, b: Buffer, name: string, who: Who): Promise<Row> {
  const t = sniff(b); if (!t) throw new AppError("Use a JPG or PNG image, or an MP4 or MOV video.", 422); checkSize(t.kind, b.length);
  const sha = createHash("sha256").update(b).digest("hex"), max = env().CREATIVE_STORAGE_GB * 1e9;
  return withOrg(orgId, async (q) => {
    // One upload at a time per organization, so several at once cannot pass the storage limit together.
    await q("select pg_advisory_xact_lock(hashtextextended($1,7))", [orgId]);
    const same = await q.one("select id,kind,name from creative_files where brand_id=$1 and sha256=$2", [brandId, sha]); if (same) return { ...same, duplicate: true };
    if ((await q.one("select coalesce(sum(bytes),0) n from creative_files"))!.n + b.length > max) throw new AppError(`Your storage of ${env().CREATIVE_STORAGE_GB} GB is full. Delete files you no longer need.`, 409);
    const f = (await q.one("insert into creative_files(org_id,brand_id,kind,name,mime,bytes,sha256,created_by) values($1,$2,$3,$4,$5,$6,$7,$8) returning id,kind,name", [orgId, brandId, t.kind, cleanName(name) || `creative.${t.ext}`, MIME[t.ext], b.length, sha, who.userId]))!;
    for (let n = 0; n * CHUNK < b.length; n++) await q("insert into creative_file_chunks(org_id,file_id,n,data) values($1,$2,$3,$4)", [orgId, f.id, n, b.subarray(n * CHUNK, (n + 1) * CHUNK)]);
    await audit(q, { userId: who.userId, actor: who.email, action: "file.uploaded", type: "creative_file", id: f.id, detail: { name: f.name, bytes: b.length } }); return { ...f, duplicate: false };
  });
}

/** One range, as a browser asks for it when it plays a video. null = send everything, "bad" = outside the file. */
export function parseRange(h: string | null, size: number): { from: number; to: number } | null | "bad" {
  const m = /^bytes=(\d*)-(\d*)$/.exec(h?.trim() ?? ""); if (!m || (!m[1] && !m[2])) return null;
  const from = m[1] ? Number(m[1]) : Math.max(0, size - Number(m[2])), to = m[1] && m[2] ? Math.min(Number(m[2]), size - 1) : size - 1;
  return from >= size || from > to ? "bad" : { from, to };
}
const piece = async (orgId: string, id: string, n: number) => { const r = await withOrg(orgId, (q) => q.one("select data from creative_file_chunks where file_id=$1 and n=$2", [id, n])); if (!r) throw new Error("creative file piece missing"); return r.data as Buffer; };

/** Reads two megabytes at a time, only as fast as the browser takes them. */
export async function fileResponse(orgId: string, id: string, range: string | null) {
  const f = await withOrg(orgId, (q) => q.one("select mime,bytes from creative_files where id=$1", [id])); if (!f) throw new AppError("File not found", 404);
  const r = parseRange(range, f.bytes); if (r === "bad") return new Response(null, { status: 416, headers: { "Content-Range": `bytes */${f.bytes}` } });
  const { from, to } = r ?? { from: 0, to: f.bytes - 1 }; let at = from;
  const body = new ReadableStream<Uint8Array>({ async pull(c) { try { const n = Math.floor(at / CHUNK), start = n * CHUNK, d = (await piece(orgId, id, n)).subarray(at - start, to + 1 - start); c.enqueue(new Uint8Array(d)); at += d.length; if (at > to) c.close(); } catch (e) { c.error(e); } } }, { highWaterMark: 0 });
  return new Response(body, { status: r ? 206 : 200, headers: { "Content-Type": f.mime, "Content-Length": String(to - from + 1), "Accept-Ranges": "bytes", "Content-Disposition": "inline", "X-Content-Type-Options": "nosniff", "Cache-Control": "private, max-age=86400", ...(r ? { "Content-Range": `bytes ${from}-${to}/${f.bytes}` } : {}) } });
}

/** Copies a stored file to a Meta ad account's library. A file already there is reused. */
export async function sendFile(orgId: string, id: string, integrationId: string, who: Who) {
  const { f, old, brand } = await withOrg(orgId, async (q) => ({ f: await q.one("select * from creative_files where id=$1", [id]), brand: (await q.one("select brand_id from integrations where id=$1", [integrationId]))?.brand_id, old: await q.one("select kind,external_id id,url,name from media_uploads where file_id=$1 and integration_id=$2", [id, integrationId]) }));
  if (!f) throw new AppError("File not found", 404); if (brand !== f.brand_id) throw new AppError("Ad account not found", 404);
  if (old && !who.isDemo) return old;
  const parts: Buffer[] = []; for (let n = 0; n * CHUNK < f.bytes; n++) parts.push(await piece(orgId, id, n));
  const r = await uploadMedia(orgId, integrationId, Buffer.concat(parts), f.name, who);
  await withOrg(orgId, (q) => q("update media_uploads set file_id=$1 where integration_id=$2 and kind=$3 and external_id=$4", [id, integrationId, r.kind, r.id])); return r;
}
