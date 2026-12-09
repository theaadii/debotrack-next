import type { Metadata } from "next";
import Link from "next/link";
import { requirePermission } from "@/lib/auth";
import { ACTIVITY_TABS as TABS, listActivities, type ActivityTab } from "@/server/activities";
import { Badge, Card } from "@/components/ui/card";
import { EmptyState, PageHeader, Pagination } from "@/components/ui/page";
import { PageSizeSelect } from "@/components/list/page-size-select";
import { pageFrom } from "@/lib/list-params";
import { clampPage, getPageSize } from "@/server/page-size";
import { formatDate, niceName } from "@/lib/utils";
import { Blank } from "@/components/ui/blank";
import { Button } from "@/components/ui/button";
import { Check, RotateCcw } from "lucide-react";
import { toggleActivityFormAction } from "../leads/actions";

export const metadata: Metadata = { title: "Activities" };

export default async function ActivitiesPage({ searchParams }: PageProps<"/activities">) {
  const session = await requirePermission("leads.view");
  const canMark = session.can("activities.manage");
  const sp = await searchParams;
  const raw = sp.tab;
  const page = pageFrom(sp.page);
  const pageSize = await getPageSize();
  const tab = TABS.some((t) => t.key === raw) ? (raw as ActivityTab) : "today";
  const { rows, total } = await listActivities(session, tab, page, pageSize);
  const hrefFor = (p: number) => `/activities?tab=${tab}&page=${p}`;
  clampPage(page, total, pageSize, hrefFor);

  return (
    <>
      <PageHeader title="Activities" subtitle="Calls, meetings and tasks planned on leads." crumbs={[{ label: "Dashboard", href: "/dashboard" }, { label: "Activities" }]} />
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <nav className="inline-flex gap-1 rounded-full border border-border p-1" aria-label="Filter">
          {TABS.map((t) => (
            <Link key={t.key} href={`/activities?tab=${t.key}`} aria-current={t.key === tab ? "page" : undefined} className={`rounded-full px-4 py-1.5 text-sm font-semibold ${t.key === tab ? "bg-brand text-brand-foreground" : "hover:bg-muted"}`}>
              {t.label}
            </Link>
          ))}
        </nav>
        <PageSizeSelect value={pageSize} />
      </div>
      <Card className="p-0">
        {rows.length === 0 ? (
          <EmptyState title="Nothing here" hint={tab === "today" ? "No calls or meetings are planned for today. Plan one from a lead's page." : undefined} />
        ) : (
          <ul className="divide-y divide-border">
            {rows.map((a) => (
              <li key={a.id} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-1 px-4 py-3 text-sm md:grid-cols-[minmax(0,1.2fr)_minmax(0,1.6fr)_auto]">
                <div className="min-w-0">
                  <p className={`font-semibold ${a.done ? "line-through opacity-60" : ""}`}>{a.title}</p>
                  <p className="text-xs text-muted-foreground">
                    {a.learner ? (a.leadId ? <Link href={`/leads/${a.leadId}`} className="text-brand hover:underline">{niceName(a.learner)}</Link> : niceName(a.learner)) : <Blank />}
                    {` · ${a.user ?? "N/A"}`}
                  </p>
                </div>
                {/* Notes: own column from md up (two lines, full text on hover); under the title on mobile, wrapping. */}
                <p title={a.comment ?? undefined} className={`col-span-2 row-start-2 min-w-0 text-xs text-muted-foreground md:col-span-1 md:col-start-2 md:row-start-1 md:line-clamp-2 md:text-sm ${a.comment ? "" : "max-md:hidden"}`}>{a.comment}</p>
                <div className="col-start-2 row-start-1 flex flex-wrap items-center justify-end gap-2 md:col-start-3">
                  {a.kind && <Badge tone="neutral">{a.kind}</Badge>}
                  <span className="text-xs tabular-nums text-muted-foreground">{formatDate(a.startsAt)}</span>
                  {canMark && a.leadId && (
                    <form action={toggleActivityFormAction.bind(null, a.id, a.leadId, !a.done)}>
                      <Button type="submit" size="sm" variant={a.done ? "ghost" : "secondary"} title={a.done ? "Move it back to open" : undefined}>
                        {a.done ? <><RotateCcw size={14} aria-hidden /> Reopen</> : <><Check size={14} aria-hidden /> Mark done</>}
                      </Button>
                    </form>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
      </Card>
      {total > 0 && <Pagination page={page} pageSize={pageSize} total={total} hrefFor={hrefFor} />}
    </>
  );
}
