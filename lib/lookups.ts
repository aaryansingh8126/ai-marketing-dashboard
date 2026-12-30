import type { Q } from "./db";
/** Names for the choice lists in record forms. */
export async function lookups(q: Q, brandId: string, ...want: ("users" | "projects" | "milestones" | "tasks" | "competitors" | "campaigns" | "ads")[]) {
  const sql: Record<string, string> = { projects: "select id,name from projects where brand_id=$1 and deleted_at is null order by name", milestones: "select id,name from milestones where brand_id=$1 and deleted_at is null order by name", tasks: "select id,title as name from tasks where brand_id=$1 and deleted_at is null order by title limit 500", competitors: "select id,name from competitors where brand_id=$1 and deleted_at is null order by name", campaigns: "select id,name from campaigns where brand_id=$1 order by name limit 500", ads: "select a.id,a.name from ads a where a.brand_id=$1 order by a.name limit 500" };
  const out: Record<string, { id: string; name: string }[]> = {}; for (const w of want) out[w] = (w === "users" ? await q("select u.id,u.name from memberships m join users u on u.id=m.user_id where m.org_id=$1 order by u.name", [q.orgId]) : await q(sql[w], [brandId])) as any; return out;
}
