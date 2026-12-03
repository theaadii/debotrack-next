import type { Metadata } from "next";
import Link from "next/link";
import { count, desc, eq, sql } from "drizzle-orm";
import { db } from "@/db";
import { activities, activityTypes, leads, learners, users } from "@/db/schema";
import { requirePermission } from "@/lib/auth";
import { Badge, Card } from "@/components/ui/card";
import { EmptyState, PageHeader, Pagination } from "@/components/ui/page";
import { PageSizeSelect } from "@/components/list/page-size-select";
import { pageFrom } from "@/lib/list-params";
import { clampPage, getPageSize } from "@/server/page-size";
import { formatDate, niceName } from "@/lib/utils";
import { TZ } from "@/server/scope";
import { Blank } from "@/components/ui/blank";
import { Button } from "@/components/ui/button";
import { Check, RotateCcw } from "lucide-react";
import { toggleActivityAction } from "../leads/actions";

export const metadata: Metadata = { title: "Activities" };

const TABS = [
  { key: "today", label: "Today" },
  { key: "overdue", label: "Overdue" },
  { key: "upcoming", label: "Upcoming" },
  { key: "done", label: "Done" },
  { key: "all", label: "All" },
] as const;

export default async function ActivitiesPage({ searchParams }: PageProps<"/activities">) {
  const session = await requirePermission("leads.view");
  const canMark = session.can("activities.manage");
  const sp = await searchParams;
  const raw = sp.tab;
  const page = pageFrom(sp.page);
  const pageSize = await getPageSize();
  const tab = TABS.some((t) => t.key === raw) ? (raw as (typeof TABS)[number]["key"]) : "today";

  const day = sql`(${activities.startsAt} at time zone ${TZ})::date`;
  const today = sql`(now() at time zone ${TZ})::date`;
  // Planned = logged by a person with a date (an activity kind "with a date" in Settings).
  const planned = sql`${activities.type} = 'user' and ${activities.startsAt} is not null`;
  const where =
    tab === "today" ? sql`${planned} and not ${activities.done} and ${day} = ${today}`
    : tab === "overdue" ? sql`${planned} and not ${activities.done} and ${activities.startsAt} < now() and ${day} < ${today}`
    : tab === "upcoming" ? sql`${planned} and not ${activities.done} and ${day} > ${today}`
    : tab === "done" ? sql`${planned} and ${activities.done}`
    : planned;

  const own = session.user.viewScope === "own" ? sql`and (${leads.ownerId} = ${session.user.id} or ${activities.userId} = ${session.user.id})` : sql``;

  const cond = sql`${where} ${own}`;

  const listing = db
    .select({ id: activities.id, kind: activityTypes.name, title: activities.title, comment: activities.comment, startsAt: activities.startsAt, done: activities.done, leadId: leads.id, learner: learners.name, user: users.name })
    .from(activities)
    .leftJoin(leads, eq(leads.id, activities.leadId))
    .leftJoin(learners, eq(learners.id, sql`coalesce(${activities.learnerId}, ${leads.learnerId})`))
    .leftJoin(users, eq(users.id, activities.userId))
    .leftJoin(activityTypes, eq(activityTypes.id, activities.typeId))
    .where(cond)
    .orderBy(tab === "done" || tab === "all" ? desc(activities.startsAt) : sql`${activities.startsAt} asc`, desc(activities.id))
    .limit(pageSize)
    .offset((page - 1) * pageSize);
  // The count needs leads too: "own work only" looks at the lead's owner.
  const [rows, [{ total } = { total: 0 }]] = await Promise.all([
    listing,
    db.select({ total: count() }).from(activities).leftJoin(leads, eq(leads.id, activities.leadId)).where(cond),
  ]);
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
              <li key={a.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-sm">
                <div className="min-w-0">
                  <p className={`font-semibold ${a.done ? "line-through opacity-60" : ""}`}>{a.title}</p>
                  <p className="text-xs text-muted-foreground">
                    {a.learner ? (a.leadId ? <Link href={`/leads/${a.leadId}`} className="text-brand hover:underline">{niceName(a.learner)}</Link> : niceName(a.learner)) : <Blank />}
                    {a.user ? ` · ${a.user}` : ""}
                  </p>
                  {a.comment && <p className="text-xs text-muted-foreground">{a.comment}</p>}
                </div>
                <div className="flex items-center gap-2">
                  {a.kind && <Badge tone="neutral">{a.kind}</Badge>}
                  <span className="text-xs tabular-nums text-muted-foreground">{formatDate(a.startsAt)}</span>
                  {canMark && a.leadId && (
                    <form action={toggleActivityAction.bind(null, a.id, a.leadId, !a.done)}>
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
