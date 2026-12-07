import type { Metadata } from "next";
import Form from "next/form";
import Link from "next/link";
import { Suspense } from "react";
import { Pencil, Plus, Trash2 } from "lucide-react";
import { requirePermission } from "@/lib/auth";
import { Badge, Card } from "@/components/ui/card";
import { Button, ButtonLink, buttonStyles } from "@/components/ui/button";
import { Input } from "@/components/ui/field";
import { EmptyState, PageHeader, Pagination } from "@/components/ui/page";
import { PageSizeSelect } from "@/components/list/page-size-select";
import { pageFrom } from "@/lib/list-params";
import { clampPage, getPageSize } from "@/server/page-size";
import { ConfirmButton } from "@/components/confirm-button";
import { Flash } from "@/components/flash";
import { deleteConnectionAction } from "./actions";
import { connectionQuery, listConnections } from "@/server/connections";

export const metadata: Metadata = { title: "Connections" };

export default async function ConnectionsPage({ searchParams }: PageProps<"/connections">) {
  const session = await requirePermission("connections.view");
  const sp = await searchParams;
  const q = connectionQuery(sp.q);
  const page = pageFrom(sp.page);
  const pageSize = await getPageSize();

  const { rows, total } = await listConnections(q, page, pageSize);
  const hrefFor = (p: number) => `/connections?${new URLSearchParams({ ...(q ? { q } : {}), page: String(p) })}`;
  clampPage(page, total, pageSize, hrefFor, sp.saved);

  const manage = session.can("connections.manage");
  const groups = new Map<string, typeof rows>();
  for (const r of rows) groups.set(r.institution ?? "N/A", [...(groups.get(r.institution ?? "N/A") ?? []), r]);

  return (
    <>
      <Suspense><Flash /></Suspense>
      <PageHeader
        title="Connections"
        subtitle="The people we know at schools and colleges: HODs, principals, TPOs."
        crumbs={[{ label: "Dashboard", href: "/dashboard" }, { label: "Connections" }]}
        actions={
          <>
            {manage && <ButtonLink href="/connections/import" variant="secondary">Import</ButtonLink>}
            {manage && <a href={`/api/export/connections${q ? `?${new URLSearchParams({ q })}` : ""}`} className={buttonStyles({ variant: "secondary" })}>Export</a>}
            {manage && <ButtonLink href="/connections/new"><Plus size={16} aria-hidden /> Add connection</ButtonLink>}
          </>
        }
      />
      <Form action="/connections" className="mb-4 flex flex-wrap gap-2" role="search">
        <Input key={q ?? ""} name="q" type="search" placeholder="Search name, designation, college, phone…" defaultValue={q} aria-label="Search" className="min-w-40 flex-1 sm:max-w-md" />
        <Button type="submit">Search</Button>
        {q && <ButtonLink href="/connections" variant="ghost">Clear</ButtonLink>}
        <div className="ml-auto"><PageSizeSelect value={pageSize} /></div>
      </Form>

      {rows.length === 0 ? (
        <Card><EmptyState title={q ? "No connections match" : "No connections yet"} hint="Add the HODs, principals and TPOs you know, grouped by their institution." action={manage && !q ? <ButtonLink href="/connections/new">Add connection</ButtonLink> : undefined} /></Card>
      ) : (
        <div className="space-y-4">
          {[...groups.entries()].map(([institution, people]) => (
            <Card key={institution} className="p-0">
              <h2 className="border-b border-border px-4 py-3 text-sm font-bold">{institution} <span className="font-normal text-muted-foreground">· {people[0]!.inInstitution}</span></h2>
              <ul className="divide-y divide-border">
                {people.map((p) => (
                  <li key={p.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-sm">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        {manage ? <Link href={`/connections/${p.id}/edit`} className="font-semibold text-brand hover:underline">{p.name}</Link> : <span className="font-semibold">{p.name}</span>}
                        {p.designation ? <Badge tone="neutral">{p.branch ? `${p.designation} · ${p.branch}` : p.designation}</Badge> : <Badge tone="muted">N/A</Badge>}
                      </div>
                      <p className="text-xs text-muted-foreground">
                        {p.phone ? <a href={`tel:${p.phone}`} className="mr-3 hover:underline">{p.phone}</a> : <span className="mr-3">N/A</span>}
                        {p.email ? <a href={`mailto:${p.email}`} className="hover:underline">{p.email}</a> : <span>N/A</span>}
                      </p>
                      {p.notes && <p className="mt-0.5 text-xs text-muted-foreground">{p.notes}</p>}
                    </div>
                    {manage && (
                      <div className="flex items-center gap-1">
                        <ButtonLink href={`/connections/${p.id}/edit`} variant="ghost" size="icon" aria-label={`Edit ${p.name}`}><Pencil size={16} /></ButtonLink>
                        <form action={deleteConnectionAction.bind(null, p.id)}>
                          <ConfirmButton message={`Delete ${p.name}?`} variant="ghost" size="icon" aria-label={`Delete ${p.name}`}><Trash2 size={16} /></ConfirmButton>
                        </form>
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            </Card>
          ))}
          <Pagination page={page} pageSize={pageSize} total={total} hrefFor={hrefFor} />
        </div>
      )}
    </>
  );
}
