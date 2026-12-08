import type { Metadata } from "next";
import { Suspense } from "react";
import Link from "next/link";
import { Plus } from "lucide-react";
import { requirePermission } from "@/lib/auth";
import { getOptions } from "@/server/options";
import { learnerFiltersFrom, listLearners } from "@/server/learners";
import { ButtonLink, buttonStyles } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Select } from "@/components/ui/field";
import { FilterBar, FilterField, buildChips, rangeText } from "@/components/filters/filter-bar";
import { pageFrom, filterQuery, withQuery } from "@/lib/list-params";
import { STUDY_YEARS } from "@/lib/year";
import { EmptyState, PageHeader, Pagination, Table, Td, Th } from "@/components/ui/page";
import { LearnersTabs } from "@/components/learners-tabs";
import { BulkBar, SelectCell, SelectHead, SelectionProvider, SelectToggle, WhenSelecting, type BulkField } from "@/components/list/selection";
import { Flash } from "@/components/flash";
import { formatDate, yearLabel, niceName, placeDetail } from "@/lib/utils";
import { bulkDeleteLearnersAction, bulkEditLearnersAction } from "./actions";
import { QuickLook } from "@/components/quick-look";
import { Sheet } from "@/components/ui/sheet";
import { ImportForm } from "@/components/import/import-form";
import { importAction } from "@/app/import-actions";
import { CsvCell } from "@/components/learners/learner-details";
import { Blank } from "@/components/ui/blank";
import { EnrolmentBadge } from "@/components/enrolment-badge";
import { DateRangeInput } from "@/components/ui/date-range-input";
import { clampPage, getPageSize } from "@/server/page-size";

export const metadata: Metadata = { title: "Learners" };

export default async function LearnersPage({ searchParams }: PageProps<"/learners">) {
  const session = await requirePermission("learners.view");
  const sp = await searchParams;
  const page = pageFrom(sp.page);
  const filters = learnerFiltersFrom(sp);
  const sort = filters.sort;
  const pageSize = await getPageSize();
  const [options, { rows, total }] = await Promise.all([getOptions(), listLearners(session, filters, page, pageSize)]);
  const manage = session.can("learners.manage");
  const seeLeads = session.can("leads.view"); // lead counts, statuses and their filters are lead data

  const query = filterQuery(sp);
  query.delete("page");
  const hrefFor = (p: number) => withQuery("/learners", query, { page: String(p) });
  clampPage(page, total, pageSize, hrefFor);

  const chips = buildChips("/learners", sp, [
    { key: "q", label: "Search", value: filters.q },
    { key: "college", label: "College", value: options.colleges.find((c) => c.id === filters.collegeId)?.name },
    { key: "year", label: "Year", value: filters.year ? yearLabel(filters.year) : undefined },
    { key: "owner", label: "Counsellor", value: options.counsellors.find((u) => u.id === filters.ownerId)?.name },
    { key: "stage", label: "Lead status", value: seeLeads ? options.stages.find((x) => x.id === filters.stageId)?.name : undefined },
    { key: "status", label: "Enrolment", value: !seeLeads ? undefined : filters.enrolment === "enrolled" ? "Enrolled" : filters.enrolment === "not" ? "Not enrolled yet" : undefined },
    { key: "degree", label: "Degree", value: filters.degree },
    { key: ["from", "to"], label: "Added", value: rangeText(filters.from, filters.to) },
  ]);

  const allScope = session.user.viewScope === "all";
  // Select mode: what each ticked learner currently has, and what can be set on all of them at once.
  const bulkValues = Object.fromEntries(rows.map((r) => [r.id, {
    kind: r.kind, owner_id: r.ownerId ? String(r.ownerId) : "", college_id: r.collegeId ? String(r.collegeId) : "", year: r.year ? String(r.year) : "", city: r.city ?? "",
  }]));
  const bulkFields: BulkField[] = [
    ...(allScope ? [{ name: "owner_id", label: "Counsellor", kind: "select" as const, noneLabel: "Unassigned", options: options.counsellors.map((u) => ({ value: String(u.id), label: u.name })) }] : []),
    // Only students have a college (working professionals have a company), so it is off when any ticked learner is a professional.
    { name: "college_id", label: "School / College", kind: "select", noneLabel: "None", options: options.colleges.map((c) => ({ value: String(c.id), label: c.name })),
      onlyWhen: { field: "kind", equals: "student", reason: "Some ticked learners are working professionals, who have a company instead of a college." } },
    { name: "year", label: "Year (students)", kind: "select", noneLabel: "None", onlyWhen: { field: "kind", equals: "student", reason: "Only students have a year of study; untick the working professionals to set it." }, options: STUDY_YEARS.map((y) => ({ value: String(y), label: yearLabel(y) })) },
    { name: "city", label: "City", kind: "text" },
  ];

  return (
    <SelectionProvider ids={rows.map((r) => r.id)}>
      <Suspense><Flash /></Suspense>
      <PageHeader
        title="Learners"
        crumbs={[{ label: "Dashboard", href: "/dashboard" }, { label: "Learners" }]}
        actions={
          <WhenSelecting
            selecting={
              <BulkBar
                noun={{ one: "learner", many: "learners" }}
                deleteWarning="Their leads, activities and quotes are deleted too."
                values={bulkValues}
                fields={bulkFields}
                onDelete={bulkDeleteLearnersAction}
                onEdit={bulkEditLearnersAction}
                canDelete={manage}
                canEdit={manage}
              />
            }
          >
            {session.can("leads.import") && (
              <Sheet label="Import" title="Import learners" openParam="import" initialOpen={sp.import === "1"}>
                <p className="mb-4 text-sm text-muted-foreground">Adds learners only, with no lead yet. A learner already saved is matched by phone or email: blank details are filled in and new phones or emails added.</p>
                <ImportForm action={importAction} mode="learners" sources={options.sources} counsellors={options.counsellors} colleges={options.colleges} canAssign={allScope} meId={session.user.id} branches={options.branches} />
              </Sheet>
            )}
            {manage && <a href={`/api/export/learners?format=xlsx&${query}`} className={buttonStyles({ variant: "secondary" })}>Export</a>}
            {manage && <ButtonLink href="/learners/new"><Plus size={16} aria-hidden /> Add learner</ButtonLink>}
          </WhenSelecting>
        }
      />
      <LearnersTabs active="learners" />

      <Card className="p-0">
        <FilterBar
          basePath="/learners"
          search={{ value: filters.q, placeholder: "Search name, phone, email, college, branch…" }}
          sort={{ value: sort, options: [{ value: "newest", label: "Newest added" }, { value: "oldest", label: "Oldest added" }, { value: "name_asc", label: "Name A to Z" }, { value: "name_desc", label: "Name Z to A" }, { value: "csv_code", label: "CSV code" }] }}
          chips={chips}
          pageSize={pageSize}
          end={manage ? <SelectToggle /> : undefined}
        >
          <FilterField label="College">
            <Select name="college" defaultValue={sp.college as string} className="w-full">
              <option value="">All colleges</option>
              {options.colleges.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </Select>
          </FilterField>
          <FilterField label="Year">
            <Select name="year" defaultValue={sp.year as string} className="w-full">
              <option value="">Any year</option>
              {STUDY_YEARS.map((y) => <option key={y} value={y}>{yearLabel(y)}</option>)}
            </Select>
          </FilterField>
          {seeLeads && (
            <>
              <FilterField label="Lead status">
                <Select name="stage" defaultValue={sp.stage as string} className="w-full">
                  <option value="">Any status</option>
                  {options.stages.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
                </Select>
              </FilterField>
              <FilterField label="Enrolment">
                <Select name="status" defaultValue={sp.status as string} className="w-full">
                  <option value="">Enrolled or not</option>
                  <option value="enrolled">Enrolled</option>
                  <option value="not">Not enrolled yet</option>
                </Select>
              </FilterField>
            </>
          )}
          {session.user.viewScope === "all" && (
            <FilterField label="Counsellor">
              <Select name="owner" defaultValue={sp.owner as string} className="w-full">
                <option value="">All counsellors</option>
                {options.counsellors.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
              </Select>
            </FilterField>
          )}
          <FilterField label="Degree">
            <Select name="degree" defaultValue={filters.degree} className="w-full">
              <option value="">All degrees</option>
              {options.degrees.map((d) => <option key={d} value={d}>{d}</option>)}
            </Select>
          </FilterField>
          <FilterField label="Added"><DateRangeInput defaultFrom={filters.from} defaultTo={filters.to} /></FilterField>
        </FilterBar>

        {rows.length === 0 ? (
          <EmptyState
            title={chips.length ? "No learners match these filters" : "No learners yet"}
            hint={chips.length ? "Try removing a filter." : "Import your collected students from a spreadsheet, or add one by hand."}
            action={!chips.length && session.can("leads.import") ? <ButtonLink href="/learners?import=1">Import learners</ButtonLink> : undefined}
          />
        ) : (
          <div className="px-1 pb-3 md:px-2">
            <Table>
              <thead>
                <tr><Th className="w-12"><SelectHead /></Th><Th>Learner</Th><Th>College / Company</Th><Th>CSV</Th>{allScope && <Th>Counsellor</Th>}{seeLeads && <Th>Status</Th>}{session.can("leads.create") && <Th><span className="sr-only">Create lead</span></Th>}</tr>
              </thead>
              <tbody>
                {rows.map((r, i) => (
                  <tr key={r.id} className={!seeLeads || r.enrolled > 0 ? "hover:bg-muted/50" : "bg-brand-tint/40 hover:bg-brand-tint"}>
                    <Td className="tabular-nums text-muted-foreground"><SelectCell id={r.id} sr={(page - 1) * pageSize + i + 1} label={r.name} /></Td>
                    <Td>
                      <QuickLook
                        data={{
                          id: r.id, name: r.name, phone: r.phones[0], email: r.emails[0], college: r.college, detail: placeDetail(r), city: r.city, owner: r.owner, added: formatDate(r.createdAt),
                          badge: seeLeads ? <EnrolmentBadge enrolled={r.enrolled} open={r.openEnquiries} lost={r.lostEnquiries} total={r.enquiries} /> : undefined,
                          stats: seeLeads ? [{ label: "Leads", value: String(r.enquiries) }, { label: "Enrolled", value: String(r.enrolled) }, { label: "Open", value: String(r.openEnquiries) }] : undefined,
                          canCreateEnquiry: session.can("leads.create"),
                        }}
                      >
                        <div className="min-w-0">
                          <Link href={`/learners/${r.id}`} className="font-semibold hover:text-brand hover:underline">{niceName(r.name)}</Link>
                          <p className="truncate text-xs tabular-nums text-muted-foreground">{[r.phones[0], r.emails[0]].filter(Boolean).join(" · ") || "N/A"}</p>
                        </div>
                      </QuickLook>
                    </Td>
                    <Td>
                      {r.college || placeDetail(r) ? (
                        <>
                          <p className="max-w-60 truncate">{r.college ?? <Blank />}</p>
                          <p className="max-w-60 truncate text-xs text-muted-foreground">{placeDetail(r)}</p>
                        </>
                      ) : <Blank />}
                    </Td>
                    <Td><CsvCell code={r.csvCode} title={r.csvTitle} /></Td>
                    {allScope && <Td>{r.owner ?? <Blank />}</Td>}
                    {seeLeads && <Td><EnrolmentBadge enrolled={r.enrolled} open={r.openEnquiries} lost={r.lostEnquiries} total={r.enquiries} /></Td>}
                    {session.can("leads.create") && (
                      <Td className="text-right">
                        <WhenSelecting selecting={null}>
                          <ButtonLink href={`/leads/new?learner=${r.id}`} variant="secondary" size="sm">Create lead</ButtonLink>
                        </WhenSelecting>
                      </Td>
                    )}
                  </tr>
                ))}
              </tbody>
            </Table>
            <Pagination page={page} pageSize={pageSize} total={total} hrefFor={hrefFor} />
          </div>
        )}
      </Card>
    </SelectionProvider>
  );
}
