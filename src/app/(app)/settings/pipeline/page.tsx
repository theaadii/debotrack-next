import type { Metadata } from "next";
import { Suspense } from "react";
import { requirePermission } from "@/lib/auth";
import { pipelineEntries } from "@/server/settings";
import { PageHeader } from "@/components/ui/page";
import { SortableListCard } from "@/components/settings/sortable-list";
import { EducationDrafts, SaveAllButton } from "@/components/settings/education-drafts";
import { Flash } from "@/components/flash";
import { FreshOnVisit } from "@/components/fresh-on-visit";
import { deleteListItemAction, reorderListAction, saveListsAction } from "../actions";

export const metadata: Metadata = { title: "Lead sources & activity types" };

/** Same cards as Degrees, branches & designations: folded until opened, drag to re-order, one Save for every edit. */
export default async function PipelinePage() {
  await requirePermission("settings.pipeline");
  const [sources, kinds, titles] = await pipelineEntries();

  return (
    <FreshOnVisit>
    <EducationDrafts save={saveListsAction}>
      <Suspense><Flash /></Suspense>
      <PageHeader
        title="Lead sources & activity types"
        subtitle="Added and renamed entries apply everywhere once you press Save; deleting and re-ordering apply at once."
        back="/settings"
        stackBack
        actions={<SaveAllButton />}
        crumbs={[{ label: "Settings", href: "/settings" }, { label: "Lead sources & activity types" }]}
      />
      <div className="grid max-w-5xl items-start gap-4 lg:grid-cols-2">
        <SortableListCard
          title="Lead sources" hint="Where a lead came from. “Referral” asks who referred them." noun="source" kind="source" rows={sources}
          del={deleteListItemAction.bind(null, "source")} reorder={reorderListAction.bind(null, "source")} deleteNote="Leads that used it will show it as not set."
        />
        <SortableListCard
          title="Activity types" hint="What can be logged on a lead. Tick “Has a date” for tasks (they ask for a day and stay open until done); leave it off for notes." noun="type" kind="activity_type"
          rows={kinds.map((k) => ({ id: k.id, name: k.name, flag: k.hasDate }))}
          del={deleteListItemAction.bind(null, "activity_type")} reorder={reorderListAction.bind(null, "activity_type")} deleteNote="Activities already logged keep their title and date."
          flag={{ label: "Has a date", hint: "Asks when it is planned, and shows under Activities" }}
        />
        <SortableListCard
          title="Note & task titles" hint="What a counsellor picks as the title. Tick where each one is offered: on notes, tasks or both." noun="title" kind="followup_title"
          rows={titles.map((t) => ({ id: t.id, name: t.name, flag: t.forNote, flag2: t.forTask }))}
          flag={{ label: "Note", hint: "Offered when adding a note" }} flag2={{ label: "Task", hint: "Offered when adding a task" }}
          del={deleteListItemAction.bind(null, "followup_title")} reorder={reorderListAction.bind(null, "followup_title")} deleteNote="Notes and tasks already saved keep their title."
        />
      </div>
    </EducationDrafts>
    </FreshOnVisit>
  );
}
