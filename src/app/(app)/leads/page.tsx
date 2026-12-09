import type { Metadata } from "next";
import Link from "next/link";
import { MenuDetails } from "@/components/ui/menu-details";
import { Suspense } from "react";
import { Columns3, List } from "lucide-react";
import { requirePermission } from "@/lib/auth";
import { getOptions } from "@/server/options";
import { leadFiltersFrom, listLeads, nextFollowUps, recentCsvBatches } from "@/server/leads";
import { FollowUpCell, FollowUpHost } from "@/components/leads/follow-up-cell";
import { ButtonLink } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Select } from "@/components/ui/field";
import { FilterBar, FilterField, buildChips, rangeText } from "@/components/filters/filter-bar";
import { text, pageFrom, filterQuery, withQuery } from "@/lib/list-params";
import { EmptyState, PageHeader, Pagination, Table, Td, Th } from "@/components/ui/page";
import { StageSelect } from "@/components/leads/stage-select";
import { BulkBar, SelectCell, SelectHead, SelectionProvider, SelectToggle, WhenSelecting, type BulkField } from "@/components/list/selection";
import { Flash } from "@/components/flash";
import { formatMoney, isReferral, niceName, placeDetail } from "@/lib/utils";
import { bulkDeleteLeadsAction, bulkEditLeadsAction } from "./actions";
import { QuickLook } from "@/components/quick-look";
import { Sheet } from "@/components/ui/sheet";
import { ImportForm } from "@/components/import/import-form";
import { importAction } from "@/app/import-actions";
import { StageBadge } from "@/components/stage-badge";
import { CsvCell } from "@/components/learners/learner-details";
import { Blank } from "@/components/ui/blank";
import { DateRangeInput } from "@/components/ui/date-range-input";
import { clampPage, getPageSize } from "@/server/page-size";

export const metadata: Metadata = { title: "Leads" };

const BOARD_LIMIT = 300;

export default async function LeadsPage({ searchParams }: PageProps<"/leads">) {
  const session = await requirePermission("leads.view");
  const sp = await searchParams;
  const board = text(sp.view) === "board";
  const page = pageFrom(sp.page);
  const filters = leadFiltersFrom(sp);
  const sort = filters.sort;

  const pageSize = await getPageSize();
  const [options, { rows, total }, csvBatches] = await Promise.all([getOptions(), listLeads(session, filters, board ? 1 : page, board ? BOARD_LIMIT : pageSize), recentCsvBatches(session, filters.csv)]);
  const stages = options.stages.map((s) => ({ id: s.id, name: s.name, kind: s.kind }));
  const canEdit = session.can("leads.edit");
  const canLog = session.can("activities.manage");
  const followUps = await nextFollowUps(board ? [] : rows.map((r) => r.id)); // none on the board (no ids: no query)

  const query = filterQuery(sp);
  query.delete("page");
  const withParams = (extra: Record<string, string>) => withQuery("/leads", query, extra);
  if (!board) clampPage(page, total, pageSize, (p) => withParams({ page: String(p) }));
  const exportQuery = new URLSearchParams(query);
  exportQuery.delete("view");

  const chips = buildChips("/leads", sp, [
    { key: "q", label: "Search", value: filters.q },
    { key: "stage", label: "Status", value: options.stages.find((x) => x.id === filters.stageId)?.name },
    { key: "source", label: "Source", value: options.sources.find((x) => x.id === filters.sourceId)?.name },
    { key: "owner", label: "Counsellor", value: options.owners.find((u) => u.id === filters.ownerId)?.name },
    { key: "program", label: "Program", value: options.allPrograms.find((x) => x.id === filters.programId)?.name },
    { key: "college", label: "College", value: options.colleges.find((x) => x.id === filters.collegeId)?.name },
    { key: "degree", label: "Degree", value: filters.degree },
    { key: "csv", label: "Import", value: filters.csv && (csvBatches.find((b) => b.code.toLowerCase() === filters.csv!.toLowerCase())?.title ?? filters.csv) },
    { key: ["from", "to"], label: "Lead date", value: rangeText(filters.from, filters.to) },
  ]);
  const filtersActive = chips.length > 0;
  const allScope = session.user.viewScope === "all";
  const canBulk = canEdit || session.can("leads.delete");

  // Select mode: what each ticked lead currently has, and what can be set on all of them at once.
  const bulkValues = board ? {} : Object.fromEntries(rows.map((r) => [r.id, {
    stage_id: String(r.stageId), owner_id: r.ownerId ? String(r.ownerId) : "", source_id: r.sourceId ? String(r.sourceId) : "",
    batch_id: r.batchId ? String(r.batchId) : "",
  }]));
  const bulkFields: BulkField[] = [
    { name: "stage_id", label: "Status", kind: "select", options: stages.map((x) => ({ value: String(x.id), label: x.name })) },
    ...(allScope ? [{ name: "owner_id", label: "Counsellor", kind: "select" as const, noneLabel: "Unassigned", options: options.owners.map((u) => ({ value: String(u.id), label: u.name })) }] : []),
    // Referral needs each lead's referrer, so it is set one lead at a time.
    { name: "source_id", label: "Lead source", kind: "select", noneLabel: "None", options: options.sources.filter((x) => !isReferral(x.name)).map((x) => ({ value: String(x.id), label: x.name })) },
    { name: "batch_id", label: "Program · Batch (sets the course fee)", kind: "select", options: options.programs.flatMap((pr) => pr.batches.map((b) => ({ value: String(b.id), label: `${pr.name} · ${b.name}` }))) },
    { name: "lost_reason", label: "Reason, if the new status is lost", kind: "text" },
  ];

  return (
    // Keyed on the view: switching List <-> Board is a soft navigation that would otherwise keep select mode's state.
    <SelectionProvider key={board ? "board" : "list"} ids={board ? [] : rows.map((r) => r.id)} initialOn={!board && text(sp.select) === "1"}>
      <Suspense>
        <Flash />
      </Suspense>
      <PageHeader
        title="Leads"
        crumbs={[{ label: "Dashboard", href: "/dashboard" }, { label: "Leads" }]}
        actions={
          <WhenSelecting
            selecting={
              <BulkBar
                noun={{ one: "lead", many: "leads" }}
                deleteWarning="Their activities are deleted too; quotes stay but lose the link."
                values={bulkValues}
                fields={bulkFields}
                onDelete={bulkDeleteLeadsAction}
                onEdit={bulkEditLeadsAction}
                canDelete={session.can("leads.delete")}
                canEdit={canEdit}
              />
            }
          >
            {session.can("leads.import") && (
              <Sheet label="Import" title="Import leads" openParam="import" initialOpen={text(sp.import) === "1"}>
                <p className="mb-4 text-sm text-muted-foreground">Each row becomes a lead. A learner already saved is matched by phone or email; if they already have an open lead, the row is skipped.</p>
                <ImportForm action={importAction} mode="leads" sources={options.sources} counsellors={options.counsellors} colleges={options.colleges} canAssign={allScope} meId={session.user.id} branches={options.branches} programs={options.programs.map((p) => ({ id: p.id, name: p.name, batches: p.batches.map((b) => ({ id: b.id, name: b.name })) }))} />
              </Sheet>
            )}
            {session.can("leads.export") && (
              <MenuDetails className="relative">
                <summary className="inline-flex h-10 cursor-pointer list-none items-center gap-2 rounded-full border border-foreground px-4 text-sm font-semibold hover:bg-brand-tint [&::-webkit-details-marker]:hidden">
                  Export
                </summary>
                <div className="absolute right-0 z-20 mt-2 w-44 rounded-xl border border-border bg-card p-1.5 shadow-lg">
                  <a className="block rounded-lg px-3 py-2 text-sm hover:bg-muted" href={`/api/export/leads?format=xlsx&${exportQuery}`}>Excel (.xlsx)</a>
                  <a className="block rounded-lg px-3 py-2 text-sm hover:bg-muted" href={`/api/export/leads?format=csv&${exportQuery}`}>CSV</a>
                </div>
              </MenuDetails>
            )}
            {session.can("leads.create") && <ButtonLink href="/leads/new">Create lead</ButtonLink>}
          </WhenSelecting>
        }
      />

      <Card className="p-0">
        <FilterBar
          basePath="/leads"
          hidden={board ? { view: "board" } : undefined}
          search={{ value: filters.q, placeholder: "Search name, phone, email, college…" }}
          sort={{ value: sort, options: [{ value: "newest", label: "Newest first" }, { value: "oldest", label: "Oldest first" }, { value: "fee_desc", label: "Fee: high to low" }, { value: "fee_asc", label: "Fee: low to high" }, { value: "name", label: "Learner A to Z" }, { value: "csv_code", label: "CSV code" }] }}
          chips={chips}
          pageSize={board ? undefined : pageSize}
          extra={
            // One button that switches to the other view.
            <ButtonLink href={withParams({ view: board ? "list" : "board" })} variant="secondary" aria-label={board ? "Switch to list view" : "Switch to board view"}>
              {board ? <><List size={15} aria-hidden /> List</> : <><Columns3 size={15} aria-hidden /> Board</>}
            </ButtonLink>
          }
          end={canBulk ? (board ? <ButtonLink href={withParams({ view: "list", select: "1" })} variant="secondary">Select</ButtonLink> : <SelectToggle />) : undefined}
        >
          <FilterField label="Status">
            <Select name="stage" defaultValue={sp.stage as string} className="w-full">
              <option value="">All statuses</option>
              {options.stages.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
            </Select>
          </FilterField>
          <FilterField label="Program">
            <Select name="program" defaultValue={sp.program as string} className="w-full">
              <option value="">All programs</option>
              {options.allPrograms.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
            </Select>
          </FilterField>
          <FilterField label="Source">
            <Select name="source" defaultValue={sp.source as string} className="w-full">
              <option value="">All sources</option>
              {options.sources.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
            </Select>
          </FilterField>
          <FilterField label="College">
            <Select name="college" defaultValue={sp.college as string} className="w-full">
              <option value="">All colleges</option>
              {options.colleges.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
            </Select>
          </FilterField>
          {session.user.viewScope === "all" && (
            <FilterField label="Counsellor">
              <Select name="owner" defaultValue={sp.owner as string} className="w-full">
                <option value="">All counsellors</option>
                {options.owners.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
              </Select>
            </FilterField>
          )}
          <FilterField label="Degree">
            <Select name="degree" defaultValue={filters.degree} className="w-full">
              <option value="">All degrees</option>
              {options.degrees.map((d) => <option key={d} value={d}>{d}</option>)}
            </Select>
          </FilterField>
          <FilterField label="Import">
            {/* The full title is listed; the code typed at import time is searchable too. */}
            <Select name="csv" defaultValue={filters.csv} className="w-full">
              <option value="">All Imports</option>
              {csvBatches.length === 0 && <option value="none" disabled>No recent imports</option>}
              {csvBatches.map((b) => <option key={b.code} value={b.code} data-keywords={b.code}>{b.title}</option>)}
            </Select>
          </FilterField>
          <FilterField label="Lead date"><DateRangeInput defaultFrom={filters.from} defaultTo={filters.to} /></FilterField>
        </FilterBar>

        {rows.length === 0 ? (
          <EmptyState
            title={filtersActive ? "No leads match these filters" : "No leads yet"}
            hint={filtersActive ? "Try clearing a filter." : "Create the first one, or import your learners from a spreadsheet."}
            action={!filtersActive && session.can("leads.create") ? <ButtonLink href="/leads/new">Create lead</ButtonLink> : undefined}
          />
        ) : board ? (
          <>
          {total > BOARD_LIMIT && (
            <p role="status" className="mx-3 mt-3 rounded-lg border border-border bg-muted/40 px-3 py-2 text-sm md:mx-4">
              Showing the first {BOARD_LIMIT} of {total} leads (in the chosen sort order). Narrow the filters, or use the list view, to see the rest.
            </p>
          )}
          {/* Only statuses that have leads; the columns share the width, and each scrolls inside after about four cards. */}
          <div className="thin-scroll flex gap-3 overflow-x-auto p-3 md:p-4">
            {options.stages.map((s) => {
              const col = rows.filter((r) => r.stageId === s.id);
              if (col.length === 0) return null;
              return (
                <section key={s.id} className="flex min-w-64 flex-1 flex-col rounded-2xl bg-muted/60 p-2" aria-label={s.name}>
                  <h2 className="mb-2 flex items-center justify-between px-1 text-sm font-bold">
                    {s.name}
                    <span className="rounded-full bg-muted px-2 py-0.5 text-xs font-semibold">{col.length}</span>
                  </h2>
                  <ul className="thin-scroll -mr-1 max-h-[29rem] space-y-2 overflow-y-auto pr-1">
                    {col.map((r) => (
                      <li key={r.id} className="rounded-xl border border-border bg-card p-3 shadow-[var(--shadow-card)]">
                        <Link href={`/leads/${r.id}`} className="block truncate text-sm font-semibold hover:underline">{niceName(r.learner)}</Link>
                        <p className="truncate text-xs text-muted-foreground">{[r.program, r.batch].filter(Boolean).join(" · ") || r.title}</p>
                        <p className="mt-1 flex justify-between text-xs text-muted-foreground">
                          <span>{r.owner ?? "N/A"}</span>
                          <span className="font-semibold text-foreground">{formatMoney(r.finalFee ?? r.courseFee)}</span>
                        </p>
                        {canEdit && <div className="mt-2"><StageSelect key={`${r.id}:${r.stageId}`} leadId={r.id} stageId={r.stageId} stages={stages} /></div>}
                      </li>
                    ))}
                  </ul>
                </section>
              );
            })}
          </div>
          </>
        ) : (
          <FollowUpHost types={options.activityTypes} titles={options.followUpTitles}>
          <div className="px-1 pb-3 md:px-2">
            <Table>
              <thead>
                <tr>
                  <Th className="w-12"><SelectHead /></Th><Th>Learner</Th><Th>Status</Th><Th>Program · Batch</Th><Th>CSV</Th>{allScope && <Th>Counsellor</Th>}<Th className="text-right">Final fee</Th><Th>Follow up</Th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r, i) => (
                  <tr key={r.id} className="hover:bg-muted/50"><Td className="tabular-nums text-muted-foreground"><SelectCell id={r.id} sr={(page - 1) * pageSize + i + 1} label={r.learner} /></Td>
                    <Td>
                      <QuickLook
                        data={{
                          id: r.learnerId, leadId: r.id, name: r.learner, phone: r.phones[0], email: r.emails[0], college: r.college, detail: placeDetail(r), city: r.city, owner: r.owner,
                          badge: <StageBadge name={r.stage} kind={r.stageKind} />,
                          stats: [{ label: "Fee", value: formatMoney(r.finalFee ?? r.courseFee) }],
                          canCreateEnquiry: false, canOpenProfile: session.can("learners.view"),
                        }}
                      >
                        <div className="min-w-0">
                          <Link href={`/leads/${r.id}`} className="font-semibold hover:text-brand hover:underline">{niceName(r.learner)}</Link>
                          <p className="max-w-56 truncate text-xs tabular-nums text-muted-foreground">{[r.phones[0], r.college].filter(Boolean).join(" · ") || "N/A"}</p>
                        </div>
                      </QuickLook>
                    </Td>
                    <Td>
                      {canEdit ? <StageSelect key={`${r.id}:${r.stageId}`} leadId={r.id} stageId={r.stageId} stages={stages} /> : <span className="text-xs font-semibold">{r.stage}</span>}
                    </Td>
                    <Td>
                      {r.program ? (
                        <p className="max-w-52 truncate" title={[r.program, r.batch].filter(Boolean).join(" · ")}>
                          {r.program}{r.batch && <span className="text-muted-foreground"> · {r.batch}</span>}
                        </p>
                      ) : <Blank />}
                    </Td>
                    <Td><CsvCell code={r.csvCode} title={r.csvTitle} /></Td>
                    {allScope && <Td className="whitespace-nowrap">{r.owner ?? <Blank />}</Td>}
                    <Td className="text-right tabular-nums">{formatMoney(r.finalFee ?? r.courseFee)}</Td>
                    <Td className="whitespace-nowrap"><FollowUpCell leadId={r.id} learner={r.learner} next={followUps.get(r.id)} canLog={canLog} /></Td>
                  </tr>
                ))}
              </tbody>
            </Table>
            <Pagination page={page} pageSize={pageSize} total={total} hrefFor={(p) => withParams({ page: String(p) })} />
          </div>
          </FollowUpHost>
        )}
      </Card>
    </SelectionProvider>
  );
}
