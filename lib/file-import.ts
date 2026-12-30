import { createHash } from "node:crypto";
import { audit, withOrg, type Q, type Row } from "./db";
import { decrypt, encrypt } from "./crypto";
import { AppError } from "./errors";
import { importCsv, IMPORTS, xlsxToCsv } from "./import";
import { assertLimit } from "./plans";
import { fetchFile } from "./safe-url";

export interface Who { userId: string | null; email: string }
const brandRow = async (q: Q, id: string) => { const b = await q.one("select * from brands where id=$1", [id]); if (!b) throw new AppError("Brand not found", 404); return b; };
/** One file, from a person or from the schedule. Keeps a history line either way, and refuses an exact repeat unless forced. */
export async function importFile(orgId: string, brandId: string, kind: string, raw: Buffer, o: { filename: string; mapping?: Record<string, string> | null; force?: boolean; who: Who }) {
  if (!Object.hasOwn(IMPORTS, kind)) throw new AppError("Unknown import type", 404);
  const sha = createHash("sha256").update(raw).digest("hex"), tx = <T,>(fn: (q: Q) => Promise<T>) => withOrg(orgId, fn);
  const note = (q: Q, status: string, r: Row) => q("insert into import_files(org_id,brand_id,kind,filename,sha256,bytes,status,rows,since,until,mapping,error,created_by) values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)", [orgId, brandId, kind, o.filename, sha, raw.length, status, r.rows ?? null, r.from ?? null, r.to ?? null, o.mapping ? JSON.stringify(o.mapping) : null, r.error ?? null, o.who.userId]);
  await tx(async (q) => {
    await brandRow(q, brandId); await assertLimit(q, "storageMb"); if (o.force) return;
    // Only the newest import counts: a file that was replaced by another one may be needed again.
    const d = await q.one("select created_at,sha256 from import_files where brand_id=$1 and kind=$2 and status='imported' order by created_at desc limit 1", [brandId, kind]);
    if (d?.sha256 === sha) throw new AppError(`This exact file was already imported on ${d.created_at.toISOString().slice(0, 10)}. Importing it again would change nothing.`, 409, { duplicate: true });
  });
  try { const text = raw.subarray(0, 4).equals(Buffer.from([0x50, 0x4b, 3, 4])) ? await xlsxToCsv(raw) : raw.toString("utf8"); return await tx(async (q) => { const r = await importCsv(q, await brandRow(q, brandId), kind, text, o.who, o.mapping ?? undefined); await note(q, "imported", r); return r; }); }
  catch (e) { if (e instanceof AppError) await tx((q) => note(q, "rejected", { error: e.message.slice(0, 1000) })); throw e; }
}

const isDuplicate = (e: unknown) => e instanceof AppError && !!(e.detail as Row)?.duplicate;
/** Reads the address once before saving it, so a wrong link, a web page or unknown columns show up now and not tomorrow. */
export async function addSource(orgId: string, brandId: string, x: { kind: string; name: string; url: string; mapping?: Record<string, string>; everyHours: number }, who: Who) {
  await withOrg(orgId, async (q) => { await brandRow(q, brandId); if ((await q.one("select count(*) n from import_sources where brand_id=$1", [brandId]))!.n >= 20) throw new AppError("A brand can have up to 20 scheduled files.", 409); });
  let r: Row | null = null; try { r = await importFile(orgId, brandId, x.kind, await fetchFile(x.url), { filename: x.name, mapping: x.mapping, who }); } catch (e) { if (!isDuplicate(e)) throw e; }
  return withOrg(orgId, async (q) => {
    const i = (await q.one("insert into import_sources(org_id,brand_id,kind,name,url_enc,host,mapping,every_hours,last_run_at,last_success_at,last_status,created_by) values($1,$2,$3,$4,$5,$6,$7,$8,now(),now(),$9,$10) returning id", [orgId, brandId, x.kind, x.name, encrypt(x.url), new URL(x.url).hostname, x.mapping ? JSON.stringify(x.mapping) : null, x.everyHours, r ? "imported" : "unchanged", who.userId]))!;
    await audit(q, { userId: who.userId, actor: who.email, action: "import_source.added", type: "import_source", id: i.id, detail: { kind: x.kind, host: new URL(x.url).hostname } }); return { id: i.id, imported: r };
  });
}
export async function runSource(orgId: string, id: string) {
  const s = await withOrg(orgId, (q) => q.one("update import_sources set last_run_at=now() where id=$1 returning *", [id])); if (!s) return { status: "gone" };
  let status = "imported", error: string | null = null, rows: number | null = null;
  try { rows = (await importFile(orgId, s.brand_id, s.kind, await fetchFile(decrypt<string>(s.url_enc)), { filename: s.name, mapping: s.mapping, who: { userId: null, email: "Scheduled import" } })).rows; }
  catch (e) { if (isDuplicate(e)) status = "unchanged"; else { status = "failed"; error = (e as Error).message.slice(0, 1000); } }
  await withOrg(orgId, (q) => q(`update import_sources set last_status=$2,last_error=$3${status === "failed" ? "" : ",last_success_at=now()"} where id=$1`, [id, status, error]));
  return { status, rows, error };
}
