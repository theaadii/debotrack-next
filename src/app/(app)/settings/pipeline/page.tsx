import type { Metadata } from "next";
import { Suspense } from "react";
import { asc } from "drizzle-orm";
import { Trash2 } from "lucide-react";
import { db } from "@/db";
import { activityTypes, leadSources } from "@/db/schema";
import { requirePermission } from "@/lib/auth";
import { Button } from "@/components/ui/button";
import { Card, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/field";
import { PageHeader } from "@/components/ui/page";
import { ConfirmButton } from "@/components/confirm-button";
import { Flash } from "@/components/flash";
import { deleteActivityTypeAction, deleteSourceAction, saveActivityTypeAction, saveSourceAction } from "../actions";

export const metadata: Metadata = { title: "Lead sources & activity types" };

/** "Has a date": the Plan form asks when it is planned, and it shows under Activities and Follow-ups. */
function DateBox({ checked, label }: { checked?: boolean; label: string }) {
  return (
    <label className="flex shrink-0 items-center gap-1.5 text-xs font-semibold text-muted-foreground" title="Asks when it is planned, and shows under Activities">
      <input type="checkbox" name="has_date" defaultChecked={checked} aria-label={label} className="h-4 w-4 accent-[var(--brand)]" />
      Has a date
    </label>
  );
}

export default async function PipelinePage() {
  await requirePermission("settings.pipeline");
  const [sources, kinds] = await Promise.all([
    db.select().from(leadSources).orderBy(asc(leadSources.name)),
    db.select().from(activityTypes).orderBy(asc(activityTypes.id)),
  ]);

  return (
    <>
      <Suspense><Flash /></Suspense>
      <PageHeader title="Lead sources & activity types" subtitle="Changes apply everywhere straight away." back="/settings" crumbs={[{ label: "Settings", href: "/settings" }, { label: "Lead sources & activity types" }]} />
      <div className="grid max-w-5xl gap-4 md:grid-cols-2">
        <Card>
          <CardTitle className="mb-1">Lead sources</CardTitle>
          <p className="mb-3 text-xs text-muted-foreground">Where a lead came from. “Referral” asks who referred them.</p>
          <ul className="space-y-2">
            {sources.map((r) => (
              <li key={r.id} className="flex items-center gap-2">
                <form action={saveSourceAction.bind(null, r.id)} className="flex flex-1 items-center gap-2">
                  <Input name="name" defaultValue={r.name} aria-label={`Lead source: ${r.name}`} maxLength={60} />
                  <Button type="submit" variant="secondary" size="sm">Save</Button>
                </form>
                <form action={deleteSourceAction.bind(null, r.id)}>
                  <ConfirmButton message={`Delete ${r.name}? Leads that used it will show it as not set.`} variant="ghost" size="icon" aria-label={`Delete ${r.name}`}><Trash2 size={16} /></ConfirmButton>
                </form>
              </li>
            ))}
          </ul>
          <form action={saveSourceAction.bind(null, null)} className="mt-3 flex items-center gap-2 border-t border-border pt-3">
            <Input name="name" placeholder="Add a source…" aria-label="Add a lead source" maxLength={60} />
            <Button type="submit" size="sm">Add</Button>
          </form>
        </Card>

        <Card>
          <CardTitle className="mb-1">Activity types</CardTitle>
          <p className="mb-3 text-xs text-muted-foreground">What can be logged on a lead with “Plan”. Tick “Has a date” for follow-ups (calls, meetings); leave it off for notes.</p>
          <ul className="space-y-2">
            {kinds.map((r) => (
              <li key={r.id} className="flex items-center gap-2">
                <form action={saveActivityTypeAction.bind(null, r.id)} className="flex flex-1 items-center gap-2">
                  <Input name="name" defaultValue={r.name} aria-label={`Activity type: ${r.name}`} maxLength={60} />
                  <DateBox checked={r.hasDate} label={`${r.name} has a date`} />
                  <Button type="submit" variant="secondary" size="sm">Save</Button>
                </form>
                <form action={deleteActivityTypeAction.bind(null, r.id)}>
                  <ConfirmButton message={`Delete ${r.name}? Activities already logged keep their title and date.`} variant="ghost" size="icon" aria-label={`Delete ${r.name}`}><Trash2 size={16} /></ConfirmButton>
                </form>
              </li>
            ))}
          </ul>
          <form action={saveActivityTypeAction.bind(null, null)} className="mt-3 flex items-center gap-2 border-t border-border pt-3">
            <Input name="name" placeholder="Add a type…" aria-label="Add an activity type" maxLength={60} />
            <DateBox label="The new type has a date" />
            <Button type="submit" size="sm">Add</Button>
          </form>
        </Card>
      </div>
    </>
  );
}
