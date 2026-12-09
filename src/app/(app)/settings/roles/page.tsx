import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { Plus, Trash2 } from "lucide-react";
import { requirePermission } from "@/lib/auth";
import { SUPER_LEVEL } from "@/lib/permissions";
import { listRoles } from "@/server/settings";
import { Badge, Card } from "@/components/ui/card";
import { RoleBadge } from "@/components/role-badge";
import { ButtonLink } from "@/components/ui/button";
import { PageHeader, Table, Td, Th } from "@/components/ui/page";
import { ConfirmButton } from "@/components/confirm-button";
import { Flash } from "@/components/flash";
import { deleteRoleAction } from "../actions";

export const metadata: Metadata = { title: "Roles" };

export default async function RolesPage() {
  await requirePermission("settings.roles");
  const rows = await listRoles();
  return (
    <>
      <Suspense><Flash /></Suspense>
      <PageHeader title="Roles & permissions" crumbs={[{ label: "Settings", href: "/settings" }, { label: "Roles" }]} actions={<ButtonLink href="/settings/roles/new"><Plus size={16} aria-hidden /> Add role</ButtonLink>} />
      <Card className="p-0">
        <div className="px-1 pb-2 md:px-2">
          <Table>
            <thead><tr><Th className="w-12">Sr</Th><Th>Role</Th><Th>Level</Th><Th>Access</Th><Th>Sees</Th><Th className="text-right">Users</Th><Th className="text-right">Actions</Th></tr></thead>
            <tbody>
              {rows.map((r, i) => (
                <tr key={r.id}><Td className="tabular-nums text-muted-foreground">{i + 1}</Td>
                  <Td>
                    <Link href={`/settings/roles/${r.id}/edit`} className="hover:opacity-80" aria-label={`Edit ${r.name}`}><RoleBadge name={r.name} level={r.level} /></Link>
                    <p className="text-xs text-muted-foreground">{r.description ?? "N/A"}</p>
                    {r.level === SUPER_LEVEL && <p className="text-xs font-semibold text-muted-foreground">Locked: always full access, can&apos;t be deleted.</p>}
                  </Td>
                  <Td className="tabular-nums">{r.level}</Td>
                  <Td>{r.type === "all" ? <Badge tone="neutral">Full access</Badge> : <Badge tone="muted">{r.count.length} permissions</Badge>}</Td>
                  <Td>{r.scope === "own" ? "Only their own" : "Everyone's"}</Td>
                  <Td className="text-right tabular-nums">{r.members}</Td>
                  <Td>
                    <div className="flex justify-end">
                      <form action={deleteRoleAction.bind(null, r.id)}>
                        <ConfirmButton message={`Delete the role ${r.name}?`} variant="ghost" size="icon" aria-label={`Delete ${r.name}${r.level === SUPER_LEVEL ? " (locked: the Super Admin role can't be deleted)" : r.members > 0 ? " (not allowed: it still has users)" : ""}`} disabled={r.members > 0 || r.level === SUPER_LEVEL} title={r.level === SUPER_LEVEL ? "The Super Admin role can't be deleted" : r.members > 0 ? "Move its users to another role first" : undefined}><Trash2 size={16} /></ConfirmButton>
                      </form>
                    </div>
                  </Td>
                </tr>
              ))}
            </tbody>
          </Table>
        </div>
      </Card>
    </>
  );
}
