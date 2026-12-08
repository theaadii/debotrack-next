import { parseId } from "@/lib/utils";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { requirePermission } from "@/lib/auth";
import { getCollege } from "@/server/learners";
import { allDegrees, collegeDegreeIds } from "@/server/colleges";
import { MapDegreesField } from "@/components/colleges/map-degrees";
import { Card } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/page";
import { ActionForm, FormGrid, TextField } from "@/components/forms";
import { updateCollegeAction } from "../../../learners/actions";
import { VersionField } from "@/components/version-field";
import { versionOf } from "@/server/version";

export const metadata: Metadata = { title: "Edit college" };

export default async function EditCollegePage({ params }: PageProps<"/colleges/[id]/edit">) {
  await requirePermission("learners.manage");
  const id = parseId((await params).id);
  if (!Number.isInteger(id)) notFound();
  const c = await getCollege(id);
  if (!c) notFound();
  const [degrees, selected] = await Promise.all([allDegrees(), collegeDegreeIds(id)]);
  return (
    <>
      <PageHeader title={`Edit · ${c.name}`} crumbs={[{ label: "Learners", href: "/learners" }, { label: "Schools & Colleges", href: "/colleges" }, { label: c.name, href: `/colleges/${id}` }, { label: "Edit" }]} />
      <Card className="max-w-2xl">
        <ActionForm action={updateCollegeAction.bind(null, id)} submitLabel="Save changes" cancelHref={`/colleges/${id}`}>
          <VersionField value={versionOf("college", c)} />
          <FormGrid>
            <TextField name="name" label="Name" required defaultValue={c.name} className="md:col-span-2" />
            <TextField name="city" label="City" defaultValue={c.city} />
            <MapDegreesField collegeName={c.name} degrees={degrees} selected={selected} />
          </FormGrid>
        </ActionForm>
      </Card>
    </>
  );
}
