import type { Metadata } from "next";
import { Suspense } from "react";
import { asc } from "drizzle-orm";
import { Trash2 } from "lucide-react";
import { db } from "@/db";
import { leadSources, leadTypes } from "@/db/schema";
import { requirePermission } from "@/lib/auth";
import { Button } from "@/components/ui/button";
import { Card, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/field";
import { PageHeader } from "@/components/ui/page";
import { ConfirmButton } from "@/components/confirm-button";
import { Flash } from "@/components/flash";
import { deleteSourceAction, deleteTypeAction, saveSourceAction, saveTypeAction } from "../actions";

export const metadata: Metadata = { title: "Lead sources & types" };

export default async function PipelinePage() {
  await requirePermission("settings.pipeline");
  const [sources, types] = await Promise.all([
    db.select().from(leadSources).orderBy(asc(leadSources.name)),
    db.select().from(leadTypes).orderBy(asc(leadTypes.id)),
  ]);

  return (
    <>
      <Suspense><Flash /></Suspense>
      <PageHeader title="Lead sources & types" subtitle="Changes apply everywhere straight away." crumbs={[{ label: "Settings", href: "/settings" }, { label: "Lead sources & types" }]} />
      <div className="grid max-w-5xl gap-4 md:grid-cols-2">
          {[
            { title: "Lead sources", rows: sources, save: saveSourceAction, del: deleteSourceAction, hint: "Where a lead came from." },
            { title: "Lead types", rows: types, save: saveTypeAction, del: deleteTypeAction, hint: "The first type is used for new leads." },
          ].map((g) => (
            <Card key={g.title}>
              <CardTitle className="mb-1">{g.title}</CardTitle>
              <p className="mb-3 text-xs text-muted-foreground">{g.hint}</p>
              <ul className="space-y-2">
                {g.rows.map((r) => (
                  <li key={r.id} className="flex items-center gap-2">
                    <form action={g.save.bind(null, r.id)} className="flex flex-1 items-center gap-2">
                      <Input name="name" defaultValue={r.name} aria-label={`${g.title}: ${r.name}`} required />
                      <Button type="submit" variant="secondary" size="sm">Save</Button>
                    </form>
                    <form action={g.del.bind(null, r.id)}>
                      <ConfirmButton message={`Delete ${r.name}? Leads that used it will show it as not set.`} variant="ghost" size="icon" aria-label={`Delete ${r.name}`}><Trash2 size={16} /></ConfirmButton>
                    </form>
                  </li>
                ))}
              </ul>
              <form action={g.save.bind(null, null)} className="mt-3 flex items-center gap-2 border-t border-border pt-3">
                <Input name="name" placeholder="Add…" aria-label={`Add to ${g.title}`} required />
                <Button type="submit" size="sm">Add</Button>
              </form>
            </Card>
          ))}
      </div>
    </>
  );
}
