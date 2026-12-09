import type { Metadata } from "next";
import Form from "next/form";
import Link from "next/link";
import { Suspense } from "react";
import { Download, Pencil, Plus, Trash2, Upload } from "lucide-react";
import { requirePermission } from "@/lib/auth";
import { listColleges } from "@/server/learners";
import { Button, ButtonLink, buttonStyles } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/field";
import { EmptyState, PageHeader, Table, Td, Th } from "@/components/ui/page";
import { LearnersTabs } from "@/components/learners-tabs";
import { ConfirmButton } from "@/components/confirm-button";
import { Flash } from "@/components/flash";
import { deleteCollegeAction } from "../learners/actions";
import { Blank } from "@/components/ui/blank";

export const metadata: Metadata = { title: "Schools & Colleges" };

export default async function CollegesPage({ searchParams }: PageProps<"/colleges">) {
  const session = await requirePermission("learners.view");
  const q = (await searchParams).q;
  const rows = await listColleges(typeof q === "string" ? q : undefined);
  const manage = session.can("learners.manage");

  return (
    <>
      <Suspense><Flash /></Suspense>
      <PageHeader
        title="Schools & Colleges"
        crumbs={[{ label: "Dashboard", href: "/dashboard" }, { label: "Learners", href: "/learners" }, { label: "Schools & Colleges" }]}
        actions={manage ? (
          <div className="flex gap-2">
            <a href={`/api/export/colleges${typeof q === "string" && q ? `?${new URLSearchParams({ q })}` : ""}`} className={buttonStyles({ variant: "secondary" })}><Download size={16} aria-hidden /> Export</a>
            <ButtonLink href="/colleges/import" variant="secondary"><Upload size={16} aria-hidden /> Import</ButtonLink>
            <ButtonLink href="/colleges/new"><Plus size={16} aria-hidden /> Add college</ButtonLink>
          </div>
        ) : undefined}
      />
      <LearnersTabs active="colleges" />
      <Card className="p-0">
        <Form action="/colleges" className="flex gap-2 border-b border-border p-3 md:p-4" role="search">
          <Input key={String(q ?? "")} name="q" type="search" placeholder="Search name or city…" defaultValue={typeof q === "string" ? q : ""} aria-label="Search" />
          <Button type="submit">Search</Button>
        </Form>
        {rows.length === 0 ? (
          <EmptyState title={q ? "No colleges match" : "No schools or colleges yet"} hint={q ? "Try another name or city." : "Students pick their college from this list. Add colleges one by one, or import a CSV of names."} />
        ) : (
          <div className="px-1 pb-3 md:px-2">
            <Table>
              <thead><tr><Th className="w-12">Sr</Th><Th>Name</Th><Th>City</Th><Th className="text-right">Learners</Th>{manage && <Th className="text-right">Actions</Th>}</tr></thead>
              <tbody>
                {rows.map((c, i) => (
                  <tr key={c.id} className="hover:bg-muted/50"><Td className="tabular-nums text-muted-foreground">{i + 1}</Td>
                    <Td>
                      <Link href={`/colleges/${c.id}`} className="font-semibold text-brand hover:underline">{c.name}</Link>
                    </Td>
                    <Td>{c.city ?? <Blank />}</Td>
                    <Td className="text-right tabular-nums">{c.learners > 0 ? <Link href={`/learners?college=${c.id}`} className="hover:underline">{c.learners}</Link> : <Blank />}</Td>
                    {manage && (
                      <Td>
                        <div className="flex items-center justify-end gap-1">
                          <ButtonLink href={`/colleges/${c.id}/edit`} variant="ghost" size="icon" aria-label={`Edit ${c.name}`}><Pencil size={16} /></ButtonLink>
                          <form action={deleteCollegeAction.bind(null, c.id)}>
                            <ConfirmButton message={`Delete ${c.name}? Its learners stay, but lose their college.`} variant="ghost" size="icon" aria-label={`Delete ${c.name}`}><Trash2 size={16} /></ConfirmButton>
                          </form>
                        </div>
                      </Td>
                    )}
                  </tr>
                ))}
              </tbody>
            </Table>
          </div>
        )}
      </Card>
    </>
  );
}
