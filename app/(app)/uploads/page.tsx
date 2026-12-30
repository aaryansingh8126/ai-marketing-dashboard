import Link from "next/link";
import { DropZone, Files, type Item } from "@/components/uploads";
import { PageHead } from "@/components/ui";
import { can } from "@/lib/auth";
import { env } from "@/lib/env";
import { day } from "@/lib/format";
import { pageContext, type SP } from "@/lib/page";
export const metadata = { title: "Uploads" };
export default async function Uploads({ searchParams }: { searchParams: SP }) {
  const { s, brand, q } = await pageContext(searchParams), edit = can(s, "create"), { files, used } = await q(async (x) => ({ files: await x("select f.id,f.kind,f.name,f.bytes,f.created_at,u.name by from creative_files f left join users u on u.id=f.created_by where f.brand_id=$1 order by f.created_at desc limit 500", [brand.id]), used: (await x.one("select coalesce(sum(bytes),0) n from creative_files"))!.n as number }));
  return <><PageHead title="Uploads" sub={`Images and videos for ${brand.name}. They stay here until someone uses one in a campaign.`}>{can(s, "campaigns") && <Link className="btn btn-secondary" href="/campaigns/new">New campaign</Link>}</PageHead>
    {edit && <DropZone brandId={brand.id} />}<Files canEdit={edit} files={files.map((f): Item => ({ id: f.id, kind: f.kind, name: f.name, bytes: f.bytes, by: f.by ?? "", at: day(f.created_at, brand.timezone) }))} />
    <p className="mt-4 text-xs text-sub">{(used / 1e9).toFixed(2)} of {env().CREATIVE_STORAGE_GB} GB used by your organization.</p></>;
}
