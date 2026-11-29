import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { CalendarClock, CalendarPlus, CheckCircle2, Circle, Info, StickyNote } from "lucide-react";
import { requireSession } from "@/lib/auth";
import { getLead, getLeadActivities } from "@/server/leads";
import { getOptions } from "@/server/options";
import { Card, CardTitle } from "@/components/ui/card";
import { ButtonLink } from "@/components/ui/button";
import { PageHeader } from "@/components/ui/page";
import { Sheet } from "@/components/ui/sheet";
import { StageSelect } from "@/components/leads/stage-select";
import { StageBadge } from "@/components/stage-badge";
import { ActivityForm } from "@/components/leads/activity-form";
import { DetailRow as Row, LearnerRows } from "@/components/learners/learner-details";
import { ConfirmButton } from "@/components/confirm-button";
import { Flash } from "@/components/flash";
import { formatDate, formatDateTime, formatMoney, initials, parseId, niceName, niceTitle } from "@/lib/utils";
import { addActivityAction, deleteLeadAction, toggleActivityAction } from "../actions";

export const metadata: Metadata = { title: "Lead" };

export default async function LeadPage({ params }: PageProps<"/leads/[id]">) {
  const session = await requireSession();
  if (!session.can("leads.view")) return notFound();
  const id = parseId((await params).id);
  if (!Number.isInteger(id)) notFound();
  const lead = await getLead(session, id);
  if (!lead) notFound();

  const [options, timeline] = await Promise.all([getOptions(), getLeadActivities(id)]);
  const stages = options.stages.map((s) => ({ id: s.id, name: s.name, kind: s.kind }));
  const canEdit = session.can("leads.edit");
  const canLog = session.can("activities.manage");
  const discount = lead.discountType && lead.discountValue ? (lead.discountType === "percent" ? `${Number(lead.discountValue)}% off` : `${formatMoney(lead.discountValue)} off`) : null;

  return (
    <>
      <Suspense>
        <Flash />
      </Suspense>
      <PageHeader
        title={niceName(lead.learner)}
        subtitle={niceTitle(lead.title)}
        back="/leads"
        crumbs={[{ label: "Leads", href: "/leads" }, { label: `#${lead.id}` }]}
        actions={
          <>
            {canLog && (
              <Sheet label={<><CalendarPlus size={15} aria-hidden /> Plan</>} title="Add a note or plan a follow-up" position="center">
                <ActivityForm action={addActivityAction.bind(null, id)} types={options.activityTypes} />
              </Sheet>
            )}
            {canEdit && <ButtonLink href={`/leads/${id}/edit`} variant="secondary">Edit</ButtonLink>}
            {session.can("leads.delete") && (
              <form action={deleteLeadAction.bind(null, id)}>
                <ConfirmButton message={`Delete the lead for ${lead.learner}? This cannot be undone.`} variant="danger-outline">Delete</ConfirmButton>
              </form>
            )}
          </>
        }
      />

      <div className="grid items-start gap-4 lg:grid-cols-2">
        <Card>
          <div className="mb-3 flex items-center gap-3">
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-brand-tint text-sm font-bold text-brand">{initials(lead.learner)}</span>
            <div className="min-w-0">
              <CardTitle>{lead.kind === "professional" ? "Working professional" : "Student"}</CardTitle>
              {session.can("learners.view") && (
                <Link href={`/learners/${lead.learnerId}`} className="text-xs font-semibold text-brand hover:underline">Open profile</Link>
              )}
            </div>
          </div>
          <dl className="divide-y divide-border">
            <LearnerRows l={lead} />
          </dl>
        </Card>

        <Card>
          <CardTitle className="mb-2">Lead details</CardTitle>
          <dl className="divide-y divide-border">
            <Row label="Status">
              {canEdit ? <StageSelect leadId={id} stageId={lead.stageId} stages={stages} /> : <StageBadge name={lead.stage} kind={lead.stageKind} />}
              {lead.stageKind === "lost" && lead.lostReason && <span className="ml-2 text-xs text-muted-foreground">({lead.lostReason})</span>}
            </Row>
            <Row label="Source">{lead.source}</Row>
            {lead.referredBy && <Row label="Referred by">{lead.referredBy}</Row>}
            <Row label="Program">{lead.program}</Row>
            <Row label="Batch">{lead.batch}</Row>
            <Row label="Course fee">{lead.courseFee ? formatMoney(lead.courseFee) : null}</Row>
            <Row label="Discount">{discount}</Row>
            <Row label="Final fee">{lead.finalFee ? <strong>{formatMoney(lead.finalFee)}</strong> : null}</Row>
            <Row label="Counsellor">{lead.owner}</Row>
            <Row label="Expected enrolment">{lead.expectedCloseDate ? formatDate(lead.expectedCloseDate) : null}</Row>
            <Row label="Lead date">{formatDate(lead.createdAt)}</Row>
            <Row label="Remarks">{lead.remarks}</Row>
          </dl>
        </Card>

        <Card className="lg:col-span-2">
          <CardTitle className="mb-3">Activity log</CardTitle>
          {timeline.length === 0 ? (
            <p className="py-6 text-center text-sm text-muted-foreground">Nothing yet.</p>
          ) : (
            <ol className="space-y-4">
              {timeline.map((a) => {
                const planned = a.type === "user" && !!a.startsAt;
                const Icon = a.type === "system" ? Info : planned ? CalendarClock : StickyNote;
                return (
                  <li key={a.id} className="flex gap-3">
                    <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-brand-tint text-brand" aria-hidden>
                      <Icon size={15} />
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-baseline justify-between gap-x-3">
                        <p className={`text-sm font-semibold ${a.done && planned ? "line-through opacity-60" : ""}`}>
                          {a.title}
                          {a.kind && a.kind !== a.title && <span className="ml-2 rounded-full bg-muted px-2 py-0.5 text-[11px] font-semibold text-muted-foreground">{a.kind}</span>}
                        </p>
                        <p className="text-xs text-muted-foreground">{formatDateTime(a.createdAt)}{a.user ? ` · ${a.user}` : ""}</p>
                      </div>
                      {a.comment && <p className="mt-0.5 whitespace-pre-wrap text-sm text-muted-foreground">{a.comment}</p>}
                      {planned && (
                        <p className="mt-1 flex items-center gap-1 text-xs text-muted-foreground">
                          <CalendarClock size={13} aria-hidden /> Planned for {formatDateTime(a.startsAt)}
                        </p>
                      )}
                      {planned && canLog && (
                        <form action={toggleActivityAction.bind(null, a.id, id)} className="mt-1">
                          <button type="submit" className="inline-flex items-center gap-1 text-xs font-semibold text-brand hover:underline">
                            {a.done ? <CheckCircle2 size={14} /> : <Circle size={14} />} {a.done ? "Done, mark as open" : "Mark as done"}
                          </button>
                        </form>
                      )}
                    </div>
                  </li>
                );
              })}
            </ol>
          )}
        </Card>
      </div>
    </>
  );
}
