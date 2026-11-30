import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { asc, eq } from "drizzle-orm";
import { KeyRound, Pencil, Plus, Trash2 } from "lucide-react";
import { ConfirmButton } from "@/components/confirm-button";
import { emailConfigured } from "@/server/email";
import { deleteUserAction, sendLoginDetailsAction } from "../actions";
import { db } from "@/db";
import { roles, users } from "@/db/schema";
import { requirePermission } from "@/lib/auth";
import { Badge, Card } from "@/components/ui/card";
import { ButtonLink } from "@/components/ui/button";
import { PageHeader, Table, Td, Th } from "@/components/ui/page";
import { Flash } from "@/components/flash";
import { formatDateTime } from "@/lib/utils";

export const metadata: Metadata = { title: "Users" };

export default async function UsersPage() {
  const me = await requirePermission("settings.users");
  const rows = await db
    .select({ id: users.id, name: users.name, email: users.email, active: users.active, lastLoginAt: users.lastLoginAt, role: roles.name })
    .from(users)
    .innerJoin(roles, eq(roles.id, users.roleId))
    .orderBy(asc(users.name));
  const emailReady = emailConfigured();
  return (
    <>
      <Suspense><Flash /></Suspense>
      <PageHeader title="Users" crumbs={[{ label: "Settings", href: "/settings" }, { label: "Users" }]} actions={<ButtonLink href="/settings/users/new"><Plus size={16} aria-hidden /> Add user</ButtonLink>} />
      <Card className="p-0">
        <div className="px-1 pb-2 md:px-2">
          <Table>
            <thead><tr><Th className="w-12">Sr</Th><Th>Name</Th><Th>Email</Th><Th>Role</Th><Th>Status</Th><Th>Last sign-in</Th><Th className="text-right">Actions</Th></tr></thead>
            <tbody>
              {rows.map((u, i) => (
                <tr key={u.id}><Td className="tabular-nums text-muted-foreground">{i + 1}</Td>
                  <Td><Link href={`/settings/users/${u.id}/edit`} className="font-semibold text-brand hover:underline">{u.name}</Link></Td>
                  <Td>{u.email}</Td>
                  <Td>{u.role}</Td>
                  <Td>{u.active ? <Badge tone="brand">Active</Badge> : <Badge tone="muted">Disabled</Badge>}</Td>
                  <Td>{formatDateTime(u.lastLoginAt)}</Td>
                  <Td>
                    <div className="flex items-center justify-end gap-1">
                      <ButtonLink href={`/settings/users/${u.id}/edit`} variant="ghost" size="icon" aria-label={`Edit ${u.name}`}><Pencil size={16} /></ButtonLink>
                      <form action={sendLoginDetailsAction.bind(null, u.id)}>
                        <ConfirmButton
                          message={`Email ${u.name} new login details? A new password is set and sent to ${u.email}; their current password stops working.`}
                          confirmLabel="Send"
                          danger={false}
                          variant="ghost"
                          size="icon"
                          aria-label={`Email ${u.name} their login details`}
                          title={emailReady ? "Email login details" : "Email sending isn't set up yet"}
                          disabled={!u.active || !emailReady}
                        >
                          <KeyRound size={16} />
                        </ConfirmButton>
                      </form>
                      <form action={deleteUserAction.bind(null, u.id)}>
                        <ConfirmButton message={`Delete ${u.name}? They will be signed out and can no longer sign in. Their leads and learners stay but become unassigned.`} variant="ghost" size="icon" aria-label={`Delete ${u.name}`} disabled={u.id === me.user.id} title={u.id === me.user.id ? "You can't delete your own account" : undefined}><Trash2 size={16} /></ConfirmButton>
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
