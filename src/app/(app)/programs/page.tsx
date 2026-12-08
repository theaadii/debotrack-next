import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { Pencil, Plus, Trash2 } from "lucide-react";
import { requirePermission } from "@/lib/auth";
import { listProgramsAndBatches } from "@/server/programs";
import { Badge, Card, CardTitle } from "@/components/ui/card";
import { ButtonLink } from "@/components/ui/button";
import { EmptyState, PageHeader, Table, Td, Th } from "@/components/ui/page";
import { ConfirmButton } from "@/components/confirm-button";
import { Flash } from "@/components/flash";
import { formatDate, formatMoney } from "@/lib/utils";
import { deleteBatchAction, deleteProgramAction, setProgramStatusAction } from "./actions";
import { ProgramStatusFilter, ProgramStatusSelect } from "@/components/programs/program-controls";
import { batchIsOpen, isProgramStatus, PROGRAM_STATUS_LABEL } from "@/lib/program-status";
import { Blank } from "@/components/ui/blank";

export const metadata: Metadata = { title: "Programs" };

export default async function ProgramsPage({ searchParams }: PageProps<"/programs">) {
  const session = await requirePermission("programs.view");
  const raw = (await searchParams).status;
  const filter = isProgramStatus(raw) ? raw : "all";
  const { programs: all, batches: bats } = await listProgramsAndBatches();
  const progs = filter === "all" ? all : all.filter((p) => p.status === filter);
  const manage = session.can("programs.manage");

  return (
    <>
      <Suspense><Flash /></Suspense>
      <PageHeader
        title="Programs & Batches"
        subtitle="The courses you offer, and each run of them with its start date and fee."
        crumbs={[{ label: "Dashboard", href: "/dashboard" }, { label: "Programs" }]}
        actions={
          <>
            <ProgramStatusFilter value={filter} />
            {manage && <><ButtonLink href="/programs/batches/new" variant="secondary"><Plus size={16} aria-hidden /> Add batch</ButtonLink><ButtonLink href="/programs/new"><Plus size={16} aria-hidden /> Add program</ButtonLink></>}
          </>
        }
      />
      {all.length === 0 ? (
        <Card><EmptyState title="No programs yet" hint={manage ? "Add your first program, then a batch with its fee. Leads pick their fee from the batch." : undefined} action={manage ? <ButtonLink href="/programs/new">Add program</ButtonLink> : undefined} /></Card>
      ) : progs.length === 0 ? (
        <Card><EmptyState title={`No ${PROGRAM_STATUS_LABEL[filter as keyof typeof PROGRAM_STATUS_LABEL].toLowerCase()} programs`} hint="Change the filter at the top to see the others." /></Card>
      ) : (
        <Card className="space-y-4 bg-muted/30">
          {progs.map((p) => {
            const mine = bats.filter((b) => b.programId === p.id);
            return (
              <Card key={p.id} className="p-0">
                <div className="flex flex-wrap items-start justify-between gap-3 border-b border-border p-4">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      {manage ? <Link href={`/programs/${p.id}/edit`}><CardTitle className="text-brand hover:underline">{p.name}</CardTitle></Link> : <CardTitle>{p.name}</CardTitle>}
                    </div>
                    <p className="mt-1 text-sm text-muted-foreground">{p.description ?? "N/A"}</p>
                  </div>
                  <div className="flex items-center gap-2">
                    {manage ? <ProgramStatusSelect id={p.id} name={p.name} status={p.status} save={setProgramStatusAction} /> : <Badge tone={p.status === "active" ? "brand" : p.status === "completed" ? "solid" : "muted"}>{PROGRAM_STATUS_LABEL[p.status]}</Badge>}
                  {manage && (
                    <>
                      <ButtonLink href={`/programs/batches/new?program=${p.id}`} variant="secondary" size="sm">Add batch</ButtonLink>
                      <ButtonLink href={`/programs/${p.id}/edit`} variant="ghost" size="icon" aria-label={`Edit ${p.name}`}><Pencil size={16} /></ButtonLink>
                      <form action={deleteProgramAction.bind(null, p.id)}>
                        <ConfirmButton message={`Delete ${p.name} and its ${mine.length} batch(es)? Leads keep their saved fee.`} variant="ghost" size="icon" aria-label={`Delete ${p.name}`}><Trash2 size={16} /></ConfirmButton>
                      </form>
                    </>
                  )}
                  </div>
                </div>
                {mine.length === 0 ? (
                  <p className="p-4 text-sm text-muted-foreground">No batches yet.</p>
                ) : (
                  <div className="px-1 pb-2 md:px-2">
                    <Table>
                      <thead><tr><Th>Batch</Th><Th>Starts</Th><Th className="text-right">Fee</Th><Th className="text-right">Seats</Th><Th>Status</Th>{manage && <Th className="text-right">Actions</Th>}</tr></thead>
                      <tbody>
                        {mine.map((b) => (
                          <tr key={b.id}>
                            <Td>{manage ? <Link href={`/programs/batches/${b.id}/edit`} className="font-semibold text-brand hover:underline">{b.name}</Link> : <span className="font-semibold">{b.name}</span>}</Td>
                            <Td>{b.startDate ? formatDate(b.startDate) : <Blank />}</Td>
                            <Td className="text-right tabular-nums">{formatMoney(b.fee)}</Td>
                            <Td className="text-right tabular-nums">{b.seats ?? <Blank />}</Td>
                            <Td>{batchIsOpen(p.status) ? <Badge tone="brand">Open</Badge> : <Badge tone="muted">Closed</Badge>}</Td>
                            {manage && (
                              <Td>
                                <div className="flex items-center justify-end gap-1">
                                  <ButtonLink href={`/programs/batches/${b.id}/edit`} variant="ghost" size="icon" aria-label={`Edit ${b.name}`}><Pencil size={16} /></ButtonLink>
                                  <form action={deleteBatchAction.bind(null, b.id)}>
                                    <ConfirmButton message={`Delete the batch ${b.name}?`} variant="ghost" size="icon" aria-label={`Delete ${b.name}`}><Trash2 size={16} /></ConfirmButton>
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
            );
          })}
        </Card>
      )}
    </>
  );
}
