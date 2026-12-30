/** Permissions are what the app checks. Roles are only named sets of permissions (the same sets are stored in role_permissions). */
export const PERMISSIONS = {
  read: "See dashboards and reports", export: "Download data and reports", data: "Import files, edit costs, run checks", work: "Projects, tasks and comments",
  create: "Creative, copy, content, personas, offers and research", campaigns: "Draft campaigns and request changes", approve: "Approve, launch and change budgets",
  connect: "Connect and disconnect accounts", manage: "Brand settings, limits, automation and team", billing: "Plan and billing",
} as const;
export type Permission = keyof typeof PERMISSIONS;
export const ROLES = {
  viewer: { label: "Viewer", can: ["read"] },
  analyst: { label: "Analyst", can: ["read", "export", "data", "work"] },
  finance_manager: { label: "Finance Manager", can: ["read", "export", "data", "work", "billing"] },
  designer: { label: "Designer", can: ["read", "work", "create"] },
  creative_strategist: { label: "Creative Strategist", can: ["read", "export", "work", "create"] },
  performance_marketer: { label: "Performance Marketer", can: ["read", "export", "data", "work", "create", "campaigns"] },
  marketing_director: { label: "Marketing Director", can: ["read", "export", "data", "work", "create", "campaigns", "approve", "connect", "manage"] },
  owner: { label: "Organization Owner", can: ["read", "export", "data", "work", "create", "campaigns", "approve", "connect", "manage", "billing"] },
} as const satisfies Record<string, { label: string; can: Permission[] }>;
export type Role = keyof typeof ROLES;
export const INVITABLE = Object.keys(ROLES).filter((r) => r !== "owner") as Exclude<Role, "owner">[];
export const allows = (role: Role, p: Permission) => (ROLES[role].can as readonly string[]).includes(p);
/** Nobody can hand out a permission they do not have. */
export const canGrant = (mine: Role, theirs: Role) => ROLES[theirs].can.every((p) => allows(mine, p));
