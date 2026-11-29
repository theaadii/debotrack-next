import type { Metadata } from "next";
import { requirePermission } from "@/lib/auth";
import { PageHeader } from "@/components/ui/page";
import { ImportForm } from "@/components/import/import-form";
import { importCollegesAction } from "@/app/import-actions";

export const metadata: Metadata = { title: "Import colleges" };

export default async function ImportCollegesPage() {
  await requirePermission("learners.manage");
  return (
    <>
      <PageHeader title="Import colleges" subtitle="Adds names to the college list that students pick from." crumbs={[{ label: "Learners", href: "/learners" }, { label: "Schools & Colleges", href: "/colleges" }, { label: "Import" }]} />
      <ImportForm action={importCollegesAction} mode="colleges" sources={[]} counsellors={[]} colleges={[]} canAssign={false} />
    </>
  );
}
