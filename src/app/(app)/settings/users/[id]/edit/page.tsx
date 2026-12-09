import { parseId } from "@/lib/utils";
import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { requirePermission } from "@/lib/auth";
import { SUPER_LEVEL } from "@/lib/permissions";
import { getUser, roleNames } from "@/server/settings";
import { Card } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/page";
import { ActionForm } from "@/components/forms";
import { UserFields } from "@/components/settings/user-fields";
import { saveUserAction } from "../../../actions";
import { VersionField } from "@/components/version-field";
import { versionOf } from "@/server/version";

export const metadata: Metadata = { title: "Edit user" };

export default async function EditUserPage({ params }: PageProps<"/settings/users/[id]/edit">) {
  const me = await requirePermission("settings.users");
  const id = parseId((await params).id);
  if (!Number.isInteger(id)) notFound();
  const [u, all] = await Promise.all([getUser(id), roleNames()]);
  if (!u) notFound();
  // Someone who ranks above you can't be changed (the save would be refused), so don't open the form.
  if ((all.find((r) => r.id === u.roleId)?.level ?? 99) < me.user.level) redirect("/forbidden");
  // Their own role stays on the list; otherwise only roles at your level or below, never the Super Admin's.
  const rs = all.filter((r) => r.id === u.roleId || (r.level > SUPER_LEVEL && r.level >= me.user.level));
  return (
    <>
      <PageHeader title={`Edit · ${u.name}`} crumbs={[{ label: "Settings", href: "/settings" }, { label: "Users", href: "/settings/users" }, { label: u.name }]} />
      <Card className="max-w-3xl">
        <ActionForm action={saveUserAction.bind(null, id)} submitLabel="Save changes" cancelHref="/settings/users">
          <VersionField value={versionOf("user", u)} />
          <UserFields editing roles={rs} d={{ name: u.name, email: u.email, role_id: String(u.roleId) }} />
        </ActionForm>
      </Card>
    </>
  );
}
