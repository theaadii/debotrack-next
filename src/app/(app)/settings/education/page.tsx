import type { Metadata } from "next";
import { Suspense } from "react";
import { requirePermission } from "@/lib/auth";
import { educationEntries } from "@/server/settings";
import { allDegrees, collegesForMapping } from "@/server/colleges";
import { PageHeader } from "@/components/ui/page";
import { SortableListCard } from "@/components/settings/sortable-list";
import { MapCollege } from "@/components/colleges/map-degrees";
import { Flash } from "@/components/flash";
import { mapDegreesAction } from "../../colleges/actions";
import { deleteListItemAction, reorderListAction, saveListItemAction } from "../actions";

export const metadata: Metadata = { title: "Degrees, branches & designations" };

export default async function EducationListsPage() {
  await requirePermission("settings.pipeline");
  const [[degreeRows, branchRows, roleRows], { colleges: collegeRows, offered }, degreeChoices] = await Promise.all([educationEntries(), collegesForMapping(), allDegrees()]);
  const note = "Records that have it keep it; it just isn't offered any more.";

  return (
    <>
      <Suspense><Flash /></Suspense>
      <PageHeader
        title="Degrees, branches & designations"
        subtitle="The lists students and connections pick from, in this order. Renaming one renames it everywhere it is used."
        back="/settings"
        crumbs={[{ label: "Settings", href: "/settings" }, { label: "Degrees, branches & designations" }]}
      />
      <div className="grid gap-4 lg:grid-cols-2 2xl:grid-cols-3">
        <SortableListCard
          title="Degree / Course" hint="Students: e.g. BE, BCA, MCA." noun="degree" rows={degreeRows}
          save={saveListItemAction.bind(null, "degree")} del={deleteListItemAction.bind(null, "degree")} reorder={reorderListAction.bind(null, "degree")} deleteNote={note}
          action={<MapCollege colleges={collegeRows} degrees={degreeChoices} offered={offered} save={mapDegreesAction} />}
        />
        <SortableListCard
          title="Branch / Stream" hint="Students, and connections whose designation has a branch." noun="branch" rows={branchRows}
          save={saveListItemAction.bind(null, "branch")} del={deleteListItemAction.bind(null, "branch")} reorder={reorderListAction.bind(null, "branch")} deleteNote={note}
        />
        <SortableListCard
          title="Designation" hint="Connections: HOD, Principal, TPO…" noun="designation" rows={roleRows.map((r) => ({ id: r.id, name: r.name, flag: r.hasBranch }))}
          save={saveListItemAction.bind(null, "designation")} del={deleteListItemAction.bind(null, "designation")} reorder={reorderListAction.bind(null, "designation")} deleteNote={note}
          flag={{ label: "Has a branch", hint: "Ask which branch / stream (e.g. HOD, Faculty)" }}
        />
      </div>
    </>
  );
}
