import type { Metadata } from "next";
import { requirePermission } from "@/lib/auth";
import { SUPER_LEVEL } from "@/lib/permissions";
import { roleNames } from "@/server/settings";
import { Card } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/page";
import { ActionForm } from "@/components/forms";
import { UserFields } from "@/components/settings/user-fields";
import { saveUserAction } from "../../actions";

export const metadata: Metadata = { title: "Add user" };

export default async function NewUserPage() {
  const me = await requirePermission("settings.users");
  // Only roles at your own level or below, and never the Super Admin's (there is one).
  const rs = (await roleNames()).filter((r) => r.level > SUPER_LEVEL && r.level >= me.user.level);
  return (
    <>
      <PageHeader title="Add user" crumbs={[{ label: "Settings", href: "/settings" }, { label: "Users", href: "/settings/users" }, { label: "Add" }]} />
      <Card className="max-w-3xl"><ActionForm action={saveUserAction.bind(null, null)} submitLabel="Create user" cancelHref="/settings/users"><UserFields roles={rs} /></ActionForm></Card>
    </>
  );
}
