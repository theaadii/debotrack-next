import { parseId } from "@/lib/utils";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { requirePermission } from "@/lib/auth";
import { getProgram } from "@/server/programs";
import { Card } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/page";
import { ActionForm } from "@/components/forms";
import { ProgramFields } from "@/components/programs/forms";
import { saveProgramAction } from "../../actions";
import { VersionField } from "@/components/version-field";
import { versionOf } from "@/server/version";

export const metadata: Metadata = { title: "Edit program" };

export default async function EditProgramPage({ params }: PageProps<"/programs/[id]/edit">) {
  await requirePermission("programs.manage");
  const id = parseId((await params).id);
  if (!Number.isInteger(id)) notFound();
  const p = await getProgram(id);
  if (!p) notFound();
  return (
    <>
      <PageHeader title={`Edit · ${p.name}`} crumbs={[{ label: "Programs", href: "/programs" }, { label: p.name }]} />
      <Card className="max-w-2xl"><ActionForm action={saveProgramAction.bind(null, id)} submitLabel="Save changes" cancelHref="/programs"><VersionField value={versionOf("program", p)} /><ProgramFields d={p} /></ActionForm></Card>
    </>
  );
}
