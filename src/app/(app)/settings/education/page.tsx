import type { Metadata } from "next";
import Form from "next/form";
import Link from "next/link";
import { Suspense } from "react";
import { requirePermission } from "@/lib/auth";
import { educationEntries } from "@/server/settings";
import { allDegrees, degreeIdsByCollege } from "@/server/colleges";
import { listColleges } from "@/server/learners";
import { Badge, Card, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/field";
import { EmptyState, PageHeader, Table, Td, Th } from "@/components/ui/page";
import { MapDegrees } from "@/components/colleges/map-degrees";
import { mapDegreesAction } from "../../colleges/actions";
import { SortableListCard } from "@/components/settings/sortable-list";
import { Flash } from "@/components/flash";
import { deleteListItemAction, reorderListAction, saveListItemAction } from "../actions";

export const metadata: Metadata = { title: "Degrees, branches & designations" };

/** Colleges shown at once: each row carries its own popup, so the list is searched rather than scrolled. */
const COLLEGES_SHOWN = 25;

export default async function EducationListsPage({ searchParams }: PageProps<"/settings/education">) {
  await requirePermission("settings.pipeline");
  const raw = (await searchParams).cq;
  const cq = typeof raw === "string" ? raw.trim().slice(0, 80) : "";
  const [[degreeRows, branchRows, roleRows], found, degreeChoices] = await Promise.all([educationEntries(), listColleges(cq || undefined), allDegrees()]);
  const shown = found.slice(0, COLLEGES_SHOWN);
  const offered = await degreeIdsByCollege(shown.map((c) => c.id));
  const degreeName = new Map(degreeChoices.map((d) => [d.id, d.name]));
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

      <Card className="mt-4 p-0">
        <div className="border-b border-border p-3 md:p-4">
          <CardTitle>Colleges &amp; their degrees</CardTitle>
          <p className="mt-0.5 text-sm text-muted-foreground">Choose which degrees each college offers. A college can offer many, and a degree can be offered by many colleges.</p>
          <Form action="/settings/education" className="mt-3 flex gap-2" role="search">
            <Input key={cq} name="cq" type="search" placeholder="Search a college or city…" defaultValue={cq} aria-label="Search colleges" />
            <Button type="submit">Search</Button>
          </Form>
        </div>
        {shown.length === 0 ? (
          <EmptyState title={cq ? "No colleges match" : "No colleges yet"} hint={cq ? "Try another name or city." : "Add colleges under Learners → Schools & Colleges."} />
        ) : (
          <div className="px-1 pb-3 md:px-2">
            <Table>
              <thead><tr><Th>College</Th><Th>City</Th><Th>Degrees</Th><Th className="text-right">Map</Th></tr></thead>
              <tbody>
                {shown.map((c) => {
                  const ids = offered.get(c.id) ?? [];
                  return (
                    <tr key={c.id} className="hover:bg-muted/50">
                      <Td><Link href={`/colleges/${c.id}`} className="font-semibold text-brand hover:underline">{c.name}</Link></Td>
                      <Td>{c.city ?? <span className="text-muted-foreground">N/A</span>}</Td>
                      <Td>
                        {ids.length === 0 ? <span className="text-muted-foreground">None yet</span> : (
                          <span className="flex flex-wrap gap-1">
                            {ids.slice(0, 3).map((id) => <Badge key={id} tone="neutral">{degreeName.get(id)}</Badge>)}
                            {ids.length > 3 && <Badge tone="muted">+{ids.length - 3}</Badge>}
                          </span>
                        )}
                      </Td>
                      <Td className="text-right"><MapDegrees collegeName={c.name} degrees={degreeChoices} selected={ids} save={mapDegreesAction.bind(null, c.id)} /></Td>
                    </tr>
                  );
                })}
              </tbody>
            </Table>
            {found.length > shown.length && <p className="px-3 pt-2 text-xs text-muted-foreground">Showing {shown.length} of {found.length}. Search to find the others.</p>}
          </div>
        )}
      </Card>
    </>
  );
}
