import type { Metadata } from "next";
import { Suspense } from "react";
import { asc } from "drizzle-orm";
import { db } from "@/db";
import { branches, degrees } from "@/db/schema";
import { requirePermission } from "@/lib/auth";
import { PageHeader } from "@/components/ui/page";
import { NameListCard } from "@/components/settings/name-list";
import { Flash } from "@/components/flash";
import { deleteListItemAction, saveListItemAction } from "../actions";

export const metadata: Metadata = { title: "Degrees & branches" };

export default async function EducationListsPage() {
  await requirePermission("settings.pipeline");
  const [degreeRows, branchRows] = await Promise.all([
    db.select().from(degrees).orderBy(asc(degrees.id)),
    db.select().from(branches).orderBy(asc(branches.id)),
  ]);
  const note = "Learners who have it keep it; it just isn't offered any more.";

  return (
    <>
      <Suspense><Flash /></Suspense>
      <PageHeader title="Degrees & branches" subtitle="What students pick from for Degree / Course and Branch / Stream. Renaming one renames it on every learner." back="/settings" crumbs={[{ label: "Settings", href: "/settings" }, { label: "Degrees & branches" }]} />
      <div className="grid max-w-5xl gap-4 md:grid-cols-2">
        <NameListCard title="Degree / Course" hint="e.g. BE, BCA, MCA." noun="degree" rows={degreeRows} save={saveListItemAction.bind(null, "degree")} del={deleteListItemAction.bind(null, "degree")} deleteNote={note} maxLength={200} />
        <NameListCard title="Branch / Stream" hint="e.g. Computer Engineering, Information Technology." noun="branch" rows={branchRows} save={saveListItemAction.bind(null, "branch")} del={deleteListItemAction.bind(null, "branch")} deleteNote={note} maxLength={200} />
      </div>
    </>
  );
}
