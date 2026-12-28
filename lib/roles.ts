export const ROLE_RANK = { viewer: 1, analyst: 2, manager: 3, admin: 4, owner: 5 } as const;
export type Role = keyof typeof ROLE_RANK;
