/** Every permission a role can hold. The administrator role holds all of them. */
export const PERMISSION_GROUPS: { group: string; items: { key: string; label: string }[] }[] = [
  {
    group: "Leads",
    items: [
      { key: "leads.view", label: "View leads" },
      { key: "leads.create", label: "Create leads" },
      { key: "leads.edit", label: "Edit leads and change status" },
      { key: "leads.delete", label: "Delete leads" },
      { key: "leads.import", label: "Import leads / learners" },
      { key: "leads.export", label: "Export leads" },
    ],
  },
  {
    group: "Learners & colleges",
    items: [
      { key: "learners.view", label: "View learners and colleges" },
      { key: "learners.manage", label: "Add, edit, delete and export learners and colleges" },
    ],
  },
  {
    group: "Quotes",
    items: [
      { key: "quotes.view", label: "View quotes and download their PDF" },
      { key: "quotes.create", label: "Create quotes" },
      { key: "quotes.edit", label: "Edit quotes" },
      { key: "quotes.delete", label: "Delete quotes" },
    ],
  },
  {
    group: "Programs",
    items: [
      { key: "programs.view", label: "View programs and batches" },
      { key: "programs.manage", label: "Add, edit and delete programs and batches" },
    ],
  },
  {
    group: "Connections",
    items: [
      { key: "connections.view", label: "View connections (HOD, Principal, TPO…)" },
      { key: "connections.manage", label: "Add, edit, delete, import and export connections" },
    ],
  },
  {
    group: "Activities",
    items: [
      { key: "activities.manage", label: "Log notes, calls, meetings and tasks" },
      { key: "activities.delete", label: "Delete notes and follow-ups" },
    ],
  },
  {
    group: "Administration",
    items: [
      { key: "settings.pipeline", label: "Manage lead sources, activity types, degrees, branches and designations" },
      { key: "notice.manage", label: "Send server shutdown notices" },
    ],
  },
];

export const ALL_PERMISSIONS = PERMISSION_GROUPS.flatMap((g) => g.items.map((i) => i.key));

/** The one Super Admin's level. Higher numbers rank lower; a user manages only people at their own level or below. */
export const SUPER_LEVEL = 1;
/** The seeded Administrator and Counsellor roles' levels. */
export const ADMIN_LEVEL = 2;
export const COUNSELLOR_LEVEL = 3;
/** Only an Administrator or a Counsellor can be a lead / learner / quote's counsellor: not the Super Admin, not a custom role. */
export const canBeCounsellor = (level: number) => level === ADMIN_LEVEL || level === COUNSELLOR_LEVEL;
/** The lowest rank (highest number) a role can be given. */
export const MAX_LEVEL = 99;

export type AccessInfo = {
  permissionType: "all" | "custom";
  permissions: string[];
  level: number;
};

export function hasPermission(access: AccessInfo, key: string): boolean {
  // Roles and permissions: the Super Admin alone, not even another full-access administrator.
  if (key === "settings.roles") return access.permissionType === "all" && access.level === SUPER_LEVEL;
  // Deleting notes and follow-ups: on for the Super Admin; anyone else only when the Super Admin ticked it, even a full-access role.
  if (key === "activities.delete") return (access.permissionType === "all" && access.level === SUPER_LEVEL) || access.permissions.includes(key);
  // Managing users is for full-access roles only, whatever a role has stored.
  return access.permissionType === "all" || (key !== "settings.users" && access.permissions.includes(key));
}

/**
 * Why someone at level `me` can't save a user (now at level `now`; undefined for a new user) with a role of `level`, or null.
 * `otherSupers`: how many other people already hold the Super Admin level. You manage only people at your level or below,
 * and the Super Admin is one person who stays.
 */
export function rankProblem(me: number, now: number | undefined, level: number, otherSupers: number): string | null {
  if (now !== undefined && now < me) return "This person ranks above you, so only someone at their level or above can change them.";
  if (level < me) return "You can't give a role that ranks above your own.";
  if (now === SUPER_LEVEL && level !== SUPER_LEVEL) return "The Super Admin can't be moved to another role.";
  if (level === SUPER_LEVEL && otherSupers > 0) return "There is only one Super Admin.";
  return null;
}
