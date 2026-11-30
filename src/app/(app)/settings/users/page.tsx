import type { Metadata } from "next";
import { Suspense } from "react";
import { asc, eq } from "drizzle-orm";
import { db } from "@/db";
import { roles, users } from "@/db/schema";
import { requirePermission } from "@/lib/auth";
import { emailConfigured } from "@/server/email";
import { Flash } from "@/components/flash";
import { UsersTable } from "@/components/settings/users-table";
import { bulkDeleteUsersAction, bulkSendLoginDetailsAction, setUserActiveAction } from "../actions";

export const metadata: Metadata = { title: "Users" };

export default async function UsersPage() {
  const me = await requirePermission("settings.users");
  const rows = await db
    .select({ id: users.id, name: users.name, email: users.email, active: users.active, lastLoginAt: users.lastLoginAt, role: roles.name })
    .from(users)
    .innerJoin(roles, eq(roles.id, users.roleId))
    .orderBy(asc(users.name));
  return (
    <>
      <Suspense><Flash /></Suspense>
      <UsersTable
        rows={rows}
        meId={me.user.id}
        emailReady={emailConfigured()}
        setActive={setUserActiveAction}
        bulkDelete={bulkDeleteUsersAction}
        bulkEmail={bulkSendLoginDetailsAction}
      />
    </>
  );
}
