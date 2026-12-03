import { parseId } from "@/lib/utils";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { requirePermission } from "@/lib/auth";
import { getRole } from "@/server/settings";
import { Card } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/page";
import { ActionForm } from "@/components/forms";
import { RoleFields } from "@/components/settings/role-fields";
import { saveRoleAction } from "../../../actions";
import { VersionField } from "@/components/version-field";
import { versionOf } from "@/server/version";

export const metadata: Metadata = { title: "Edit role" };

export default async function EditRolePage({ params }: PageProps<"/settings/roles/[id]/edit">) {
  await requirePermission("settings.roles");
  const id = parseId((await params).id);
  if (!Number.isInteger(id)) notFound();
  const r = await getRole(id);
  if (!r) notFound();
  return (
    <>
      <PageHeader title={`Edit · ${r.name}`} crumbs={[{ label: "Settings", href: "/settings" }, { label: "Roles", href: "/settings/roles" }, { label: r.name }]} />
      <Card className="max-w-3xl"><ActionForm action={saveRoleAction.bind(null, id)} submitLabel="Save changes" cancelHref="/settings/roles"><VersionField value={versionOf("role", r)} /><RoleFields d={r} /></ActionForm></Card>
    </>
  );
}
