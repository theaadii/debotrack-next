import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { requireSession } from "@/lib/auth";
import { getDashboard } from "@/server/dashboard";
import { rolloverDue } from "@/server/year-rollover";
import { Card, CardTitle } from "@/components/ui/card";
import { ButtonLink } from "@/components/ui/button";
import { EmptyState, PageHeader } from "@/components/ui/page";
import { StageBadge } from "@/components/stage-badge";
import { formatDate, formatMoney, niceName, niceTitle } from "@/lib/utils";
import { EnquiryChart } from "./chart";

export const metadata: Metadata = { title: "Dashboard" };

const PERIODS = [7, 30, 90] as const;

export default async function DashboardPage({ searchParams }: PageProps<"/dashboard">) {
  const session = await requireSession();
  // Everything below is lead data.
  if (!session.can("leads.view")) {
    return (
      <>
        <PageHeader title="Dashboard" subtitle="Admissions at a glance" />
        <Card><EmptyState title="Nothing to show here" hint="Your role can't view leads. Use the menu to open the pages you have access to." /></Card>
      </>
    );
  }
  const raw = Number((await searchParams).days);
  const days = (PERIODS as readonly number[]).includes(raw) ? raw : 30;
  await connection(); // rolloverDue reads today's date; wait for a real request first (else: "unstable value `new Date()`")
  const [d, yearsDue] = await Promise.all([getDashboard(session, days), rolloverDue(session)]);
  const totalOpen = d.stages.reduce((n, s) => n + s.count, 0);

  const stats = [
    { label: "New leads", value: String(d.newEnq), note: "in this period" },
    { label: "Enrolled", value: String(d.enrolled), note: "in this period" },
    { label: "Conversion", value: d.conversion === null ? "No data" : `${d.conversion}%`, note: "of these leads enrolled" },
    { label: "Fees enrolled", value: formatMoney(d.fees), note: "after discounts" },
    { label: "Open leads", value: String(d.openEnq), note: d.cold ? `${d.cold} going cold (14+ days)` : "none going cold" },
    { label: "Follow-ups today", value: String(d.followUpCount), note: d.overdue ? `${d.overdue} overdue` : "none overdue" },
  ];

  return (
    <>
      <PageHeader
        title="Dashboard"
        subtitle="Admissions at a glance"
        actions={
          <nav className="flex gap-1 rounded-full border border-border bg-card p-1" aria-label="Period">
            {PERIODS.map((p) => (
              <Link
                key={p}
                href={`/dashboard?days=${p}`}
                aria-current={p === days ? "true" : undefined}
                className={`rounded-full px-3 py-1 text-xs font-semibold transition-colors ${p === days ? "bg-brand text-brand-foreground" : "hover:bg-muted"}`}
              >
                Last {p} days
              </Link>
            ))}
          </nav>
        }
      />

      {yearsDue !== null && (
        <Card className="mb-4 flex flex-wrap items-center justify-between gap-3 bg-brand-tint">
          <div>
            <p className="font-bold">Update Year of study?</p>
            <p className="text-sm text-muted-foreground">It&apos;s the yearly update: {yearsDue} student{yearsDue === 1 ? "" : "s"} can move up a year.</p>
          </div>
          <ButtonLink href="/learners/year-update">Review students</ButtonLink>
        </Card>
      )}

      <Card className="mb-4 p-0">
        <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-[inherit] bg-border md:grid-cols-3 xl:grid-cols-6" aria-label="Key numbers">
          {stats.map((s) => (
            <div key={s.label} className="bg-card p-4 md:p-5">
              <dt className="text-sm text-muted-foreground">{s.label}</dt>
              <dd className="mt-1 text-2xl font-extrabold tabular-nums tracking-tight">{s.value}</dd>
              <p className="mt-0.5 text-xs text-muted-foreground">{s.note}</p>
            </div>
          ))}
        </dl>
      </Card>

      <Card className="mb-4">
        <div className="mb-4 flex items-baseline justify-between gap-2">
          <CardTitle>Where learners are now</CardTitle>
          <span className="text-sm text-muted-foreground">{d.openEnq} open</span>
        </div>
        {d.openEnq === 0 || totalOpen === 0 ? (
          <p className="py-6 text-center text-sm text-muted-foreground">No open leads right now.</p>
        ) : (
          <>
            <div className="flex h-3 gap-1 overflow-hidden rounded-full" role="img" aria-label={d.stages.map((s) => `${s.name} ${s.count}`).join(", ")}>
              {d.stages.filter((s) => s.count > 0).map((s, i) => (
                <span key={s.id} className="h-full min-w-2 rounded-full bg-brand" style={{ flexGrow: s.count, opacity: Math.max(0.35, 1 - i * 0.18) }} />
              ))}
            </div>
            <ul className="mt-4 grid grid-cols-2 gap-x-6 gap-y-3 sm:grid-cols-3 lg:grid-cols-6">
              {d.stages.map((s) => (
                <li key={s.id} className="min-w-0">
                  <p className="truncate text-sm text-muted-foreground">{s.name}</p>
                  <p className="text-xl font-bold tabular-nums">{s.count}</p>
                </li>
              ))}
            </ul>
          </>
        )}
      </Card>

      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_380px] xl:items-start">
        <div className="space-y-4">
          <Card>
            <div className="mb-3 flex items-baseline gap-2">
              <CardTitle>Leads &amp; enrolments</CardTitle>
              <span className="text-xs text-muted-foreground">per day</span>
            </div>
            <EnquiryChart data={d.series} />
          </Card>

          <div className="grid gap-4 lg:grid-cols-2">
            {[
              { title: "Leads by source", rows: d.bySource },
              { title: "Leads by program", rows: d.byProgram },
            ].map((g) => (
              <Card key={g.title}>
                <CardTitle className="mb-3">{g.title}</CardTitle>
                {g.rows.length === 0 ? (
                  <p className="py-6 text-center text-sm text-muted-foreground">Nothing in this period.</p>
                ) : (
                  <table className="w-full text-sm">
                    <thead><tr className="text-left text-xs text-muted-foreground"><th className="pb-1 font-semibold">Name</th><th className="pb-1 text-right font-semibold">Leads</th><th className="pb-1 text-right font-semibold">Enrolled</th></tr></thead>
                    <tbody>
                      {g.rows.map((r) => (
                        <tr key={r.name} className="border-t border-border"><td className="py-2">{r.name}</td><td className="py-2 text-right tabular-nums">{r.enquiries}</td><td className="py-2 text-right tabular-nums">{r.enrolled}</td></tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </Card>
            ))}
          </div>

          {session.user.viewScope === "all" && (
            <Card>
              <CardTitle className="mb-3">Counsellors</CardTitle>
              {d.counsellors.length === 0 ? (
                <p className="py-6 text-center text-sm text-muted-foreground">No counsellors yet.</p>
              ) : (
                <table className="w-full text-sm">
                  <thead><tr className="text-left text-xs text-muted-foreground"><th className="pb-1 font-semibold">Name</th><th className="pb-1 text-right font-semibold">Leads</th><th className="pb-1 text-right font-semibold">Enrolled</th><th className="pb-1 text-right font-semibold">Fees</th></tr></thead>
                  <tbody>
                    {d.counsellors.map((c) => (
                      <tr key={c.name} className="border-t border-border"><td className="py-2">{c.name}</td><td className="py-2 text-right tabular-nums">{c.enquiries}</td><td className="py-2 text-right tabular-nums">{c.enrolled}</td><td className="py-2 text-right tabular-nums">{formatMoney(c.fees)}</td></tr>
                    ))}
                  </tbody>
                </table>
              )}
            </Card>
          )}
        </div>

        <div className="space-y-4">
          <Card>
            <div className="mb-3 flex items-baseline justify-between gap-2">
              <CardTitle>Follow-ups today</CardTitle>
              <span className="text-xs text-muted-foreground">{d.followUpCount} planned</span>
            </div>
            {d.followUps.length === 0 ? (
              <p className="py-6 text-center text-sm text-muted-foreground">No calls or meetings planned for today.</p>
            ) : (
              <ul className="divide-y divide-border">
                {d.followUps.map((f) => (
                  <li key={f.id} className="flex items-center justify-between gap-3 py-2.5 text-sm">
                    <div className="min-w-0">
                      <p className="truncate font-semibold">{f.title}</p>
                      <p className="truncate text-xs text-muted-foreground">
                        {f.learner ? niceName(f.learner) : "N/A"} · <span>{f.type}</span>
                      </p>
                    </div>
                  </li>
                ))}
              </ul>
            )}
            <Link href="/activities" className="mt-3 inline-block text-sm font-semibold text-brand hover:underline">
              All activities
            </Link>
          </Card>

          <Card>
            <CardTitle className="mb-3">Latest leads</CardTitle>
            {d.latest.length === 0 ? (
              <EmptyState
                title="No leads yet"
                hint={session.can("leads.create") ? "Add the first one, or import your learners from a spreadsheet." : undefined}
                action={
                  session.can("leads.create") ? (
                    <Link href="/leads/new" className="text-sm font-semibold text-brand underline">
                      Add the first one
                    </Link>
                  ) : undefined
                }
              />
            ) : (
              <ul className="divide-y divide-border">
                {d.latest.map((l) => (
                  <li key={l.id} className="flex items-center justify-between gap-3 py-2.5 text-sm">
                    <div className="min-w-0">
                      <Link href={`/leads/${l.id}`} className="block truncate font-semibold hover:underline">
                        {niceName(l.learner)}
                      </Link>
                      <p className="truncate text-xs text-muted-foreground">
                        {niceTitle(l.title)} · {formatDate(l.createdAt)}
                      </p>
                    </div>
                    <StageBadge name={l.stage} kind={l.kind} />
                  </li>
                ))}
              </ul>
            )}
            <Link href="/leads" className="mt-3 inline-block text-sm font-semibold text-brand hover:underline">
              All leads
            </Link>
          </Card>

          <Card>
            <CardTitle className="mb-3">Upcoming &amp; ongoing batches</CardTitle>
            {d.upcomingBatches.length === 0 ? (
              <p className="py-6 text-center text-sm text-muted-foreground">No open batches.{session.can("programs.manage") && " Add one under Programs."}</p>
            ) : (
              <ul className="divide-y divide-border">
                {d.upcomingBatches.map((b) => (
                  <li key={b.id} className="py-2.5 text-sm">
                    <p className="truncate font-semibold">{b.program} · {b.name}</p>
                    <p className="text-xs text-muted-foreground">
                      {b.startDate ? `Starts ${formatDate(b.startDate)}` : "Starts N/A"}
                      {" · "}{b.enrolled}{b.seats ? ` / ${b.seats}` : ""} enrolled, {b.enquiries} leads
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
      </div>
    </>
  );
}
