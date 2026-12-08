import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { requirePermission } from "@/lib/auth";
import { allDegrees, getCollegeProfile } from "@/server/colleges";
import { Card, CardTitle } from "@/components/ui/card";
import { ButtonLink } from "@/components/ui/button";
import { Blank } from "@/components/ui/blank";
import { EmptyState, PageHeader, Table, Td, Th } from "@/components/ui/page";
import { Flash } from "@/components/flash";
import { MapDegrees } from "@/components/colleges/map-degrees";
import { DetailRow as Row } from "@/components/learners/learner-details";
import { formatDate, parseId } from "@/lib/utils";
import { mapDegreesAction } from "../actions";

export const metadata: Metadata = { title: "College" };

export default async function CollegePage({ params }: PageProps<"/colleges/[id]">) {
  const session = await requirePermission("learners.view");
  const id = parseId((await params).id);
  if (!Number.isInteger(id)) notFound();
  const p = await getCollegeProfile(session, id);
  if (!p) notFound();
  const { college: c } = p;
  const manage = session.can("learners.manage");
  const mayMap = manage || session.can("settings.pipeline");
  const choices = mayMap ? await allDegrees() : [];

  const totals = [
    { label: "Students", value: p.students, href: `/learners?college=${id}` },
    { label: "Leads", value: p.leads },
    { label: "Connections", value: p.connections?.length ?? null },
  ];

  return (
    <>
      <Suspense><Flash /></Suspense>
      <PageHeader
        title={c.name}
        back="/colleges"
        stackBack
        crumbs={[{ label: "Learners", href: "/learners" }, { label: "Schools & Colleges", href: "/colleges" }, { label: c.name }]}
        actions={manage ? <ButtonLink href={`/colleges/${id}/edit`} variant="secondary">Edit</ButtonLink> : undefined}
      />
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_360px] lg:items-start">
        <div className="order-1 space-y-4">
          <Card>
            <CardTitle className="mb-3">College Details</CardTitle>
            <dl className="divide-y divide-border">
              <Row label="Name">{c.name}</Row>
              <Row label="City">{c.city}</Row>
              <Row label="Added">{formatDate(c.createdAt)}</Row>
            </dl>
          </Card>

          {p.connections && (
            <Card className="p-0">
              <div className="flex items-baseline justify-between gap-2 p-4 pb-2 md:p-5 md:pb-2">
                <CardTitle>Connections</CardTitle>
                <span className="text-sm text-muted-foreground">{p.connections.length ? `${p.connections.length} in total` : "N/A"}</span>
              </div>
              {p.connections.length === 0 ? (
                <EmptyState title="N/A" hint="People you know here (HOD, TPO, Principal…) show up once they are added under Connections." />
              ) : (
                <div className="px-1 pb-3 md:px-2">
                  <Table>
                    <thead><tr><Th className="w-12">Sr</Th><Th>Name</Th><Th>Designation</Th><Th>Branch</Th><Th>Phone</Th><Th>Email</Th></tr></thead>
                    <tbody>
                      {p.connections.map((n, i) => (
                        <tr key={n.id} className="hover:bg-muted/50">
                          <Td className="tabular-nums text-muted-foreground">{i + 1}</Td>
                          <Td className="font-semibold">{n.name}</Td>
                          <Td>{n.designation ?? <Blank />}</Td>
                          <Td>{n.branch ?? <Blank />}</Td>
                          <Td>{n.phone ? <a href={`tel:${n.phone}`} className="text-brand hover:underline">{n.phone}</a> : <Blank />}</Td>
                          <Td className="break-all">{n.email ? <a href={`mailto:${n.email}`} className="text-brand hover:underline">{n.email}</a> : <Blank />}</Td>
                        </tr>
                      ))}
                    </tbody>
                  </Table>
                </div>
              )}
            </Card>
          )}
        </div>

        <div className="order-2 space-y-4 lg:sticky lg:top-20">
          <Card>
            <CardTitle className="mb-2">From this college</CardTitle>
            <dl className="divide-y divide-border">
              {totals.map((t) => (
                <div key={t.label} className="flex items-baseline justify-between gap-3 py-2 text-sm">
                  <dt className="text-muted-foreground">{t.label}</dt>
                  <dd className="text-lg font-bold tabular-nums">
                    {!t.value ? <Blank /> : t.href ? <Link href={t.href} className="hover:underline">{t.value}</Link> : t.value}
                  </dd>
                </div>
              ))}
            </dl>
          </Card>

          <Card className="p-0">
            <div className="flex flex-wrap items-start justify-between gap-2 p-4 pb-2 md:p-5 md:pb-2">
              <div>
                <CardTitle>Degrees offered</CardTitle>
                <p className="text-sm text-muted-foreground">{p.degrees.length ? `${p.degrees.length} in total` : "N/A"}</p>
              </div>
              {mayMap && <MapDegrees collegeName={c.name} degrees={choices} selected={p.degrees.map((d) => d.id)} save={mapDegreesAction.bind(null, id)} />}
            </div>
            {p.degrees.length === 0 ? (
              <EmptyState title="N/A" hint={mayMap ? "Use “Map degrees” to choose the degrees this college offers." : "Nobody has chosen the degrees this college offers yet."} />
            ) : (
              <div className="px-1 pb-3 md:px-2">
                <Table>
                  <thead><tr><Th className="w-12">Sr</Th><Th>Degree</Th></tr></thead>
                  <tbody>
                    {p.degrees.map((d, i) => (
                      <tr key={d.id} className="hover:bg-muted/50">
                        <Td className="tabular-nums text-muted-foreground">{i + 1}</Td>
                        <Td className="font-semibold">{d.name}</Td>
                      </tr>
                    ))}
                  </tbody>
                </Table>
              </div>
            )}
          </Card>
        </div>
      </div>
    </>
  );
}
