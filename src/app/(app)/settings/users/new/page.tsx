import type { Metadata } from "next";
import { requirePermission } from "@/lib/auth";
import { roleNames } from "@/server/settings";
import { Card } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/page";
import { ActionForm } from "@/components/forms";
import { UserFields } from "@/components/settings/user-fields";
import { saveUserAction } from "../../actions";

export const metadata: Metadata = { title: "Add user" };

export default async function NewUserPage() {
  await requirePermission("settings.users");
  const rs = await roleNames();
  return (
    <>
      <PageHeader title="Add user" crumbs={[{ label: "Settings", href: "/settings" }, { label: "Users", href: "/settings/users" }, { label: "Add" }]} />
      <Card className="max-w-3xl"><ActionForm action={saveUserAction.bind(null, null)} submitLabel="Create user" cancelHref="/settings/users"><UserFields roles={rs} /></ActionForm></Card>
    </>
  );
}
