import { parseId } from "@/lib/utils";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { requirePermission } from "@/lib/auth";
import { getConnection } from "@/server/connections";
import { getOptions } from "@/server/options";
import { Card } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/page";
import { ActionForm } from "@/components/forms";
import { ConnectionFields } from "@/components/connections/fields";
import { saveConnectionAction } from "../../actions";
import { VersionField } from "@/components/version-field";
import { versionOf } from "@/server/version";

export const metadata: Metadata = { title: "Edit connection" };

export default async function EditConnectionPage({ params }: PageProps<"/connections/[id]/edit">) {
  await requirePermission("connections.manage");
  const id = parseId((await params).id);
  if (!Number.isInteger(id)) notFound();
  const [row, options] = await Promise.all([getConnection(id), getOptions()]);
  if (!row) notFound();
  return (
    <>
      <PageHeader title={`Edit · ${row.name}`} crumbs={[{ label: "Connections", href: "/connections" }, { label: row.name }]} />
      <Card className="max-w-3xl">
        <ActionForm action={saveConnectionAction.bind(null, id)} submitLabel="Save changes" cancelHref="/connections">
          <VersionField value={versionOf("connection", row)} />
          <ConnectionFields colleges={options.colleges} designations={options.designations} branches={options.branches} d={row} />
        </ActionForm>
      </Card>
    </>
  );
}
