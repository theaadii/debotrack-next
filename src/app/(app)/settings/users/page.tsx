import type { Metadata } from "next";
import { Suspense } from "react";
import { requirePermission } from "@/lib/auth";
import { emailConfigured } from "@/server/email";
import { listUsers } from "@/server/settings";
import { Flash } from "@/components/flash";
import { UsersTable } from "@/components/settings/users-table";
import { bulkDeleteUsersAction, bulkSendLoginDetailsAction, setUserActiveAction } from "../actions";

export const metadata: Metadata = { title: "Users" };

export default async function UsersPage() {
  const me = await requirePermission("settings.users");
  const rows = await listUsers();
  return (
    <>
      <Suspense><Flash /></Suspense>
      <UsersTable
        rows={rows}
        meId={me.user.id}
        meLevel={me.user.level}
        emailReady={emailConfigured()}
        setActive={setUserActiveAction}
        bulkDelete={bulkDeleteUsersAction}
        bulkEmail={bulkSendLoginDetailsAction}
      />
    </>
  );
}
