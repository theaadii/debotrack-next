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
    items: [{ key: "activities.manage", label: "Log notes, calls, meetings and tasks" }],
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

export type AccessInfo = {
  permissionType: "all" | "custom";
  permissions: string[];
};

/** Users and roles decide who can do what, so only a full-access administrator may touch them, whatever a role has stored. */
const ADMIN_ONLY = ["settings.users", "settings.roles"];

export function hasPermission(access: AccessInfo, key: string): boolean {
  return access.permissionType === "all" || (!ADMIN_ONLY.includes(key) && access.permissions.includes(key));
}
