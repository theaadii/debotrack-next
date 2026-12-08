import { BookUser, CalendarCheck, FileText, FolderKanban, GraduationCap, BadgeCheck, LayoutDashboard, Settings, Users, type LucideIcon } from "lucide-react";

export type NavItem = { label: string; href: string; icon: LucideIcon; group: "Admissions" | "Catalogue" | "Administration"; permission?: string; anyOf?: string[]; /** Other sections shown as this item (highlighted too). */ also?: string[] };

/** Sidebar order = importance: the dashboard, then the daily work, then reference data, then settings. */
export const NAV: NavItem[] = [
  { label: "Dashboard", href: "/dashboard", icon: LayoutDashboard, group: "Admissions" },
  { label: "Learners", group: "Admissions", href: "/learners", icon: GraduationCap, permission: "learners.view", also: ["/colleges"] },
  { label: "Leads", group: "Admissions", href: "/leads", icon: Users, permission: "leads.view" },
  { label: "Enrolments", group: "Admissions", href: "/enrollments", icon: BadgeCheck, permission: "leads.view" },
  { label: "Quotes", group: "Admissions", href: "/quotes", icon: FileText, permission: "quotes.view" },
  { label: "Activities", group: "Admissions", href: "/activities", icon: CalendarCheck, permission: "leads.view" },
  { label: "Programs", group: "Catalogue", href: "/programs", icon: FolderKanban, permission: "programs.view" },
  { label: "Connections", group: "Catalogue", href: "/connections", icon: BookUser, permission: "connections.view" },
  { label: "Settings", group: "Administration", href: "/settings", icon: Settings, anyOf: ["settings.users", "settings.roles", "settings.pipeline", "notice.manage"] },
];

const GROUPS = ["Admissions", "Catalogue", "Administration"] as const;

/** The sidebar for someone who passes `can`: the entries they may open, grouped, with empty groups left out. */
export function visibleNav(can: (key: string) => boolean) {
  const items = NAV.filter((i) => (i.permission ? can(i.permission) : i.anyOf ? i.anyOf.some(can) : true));
  return GROUPS.map((name) => ({ name, items: items.filter((i) => i.group === name) })).filter((g) => g.items.length > 0);
}
