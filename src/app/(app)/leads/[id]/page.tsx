import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { ArrowUpRight, Layers, Pencil, User, Wallet } from "lucide-react";
import { requirePermission } from "@/lib/auth";
import { getLead, getLeadActivities } from "@/server/leads";
import { getOptions } from "@/server/options";
import { ButtonLink } from "@/components/ui/button";
import { PageHeader } from "@/components/ui/page";
import { StageSelect } from "@/components/leads/stage-select";
import { StageBadge } from "@/components/stage-badge";
import { CardHead, FollowUpCard, NotesCard, Panel, ProgressCard, isNote, isOpenFollowUp } from "@/components/leads/lead-cards";
import { ActivityLogCard } from "@/components/leads/activity-log-card";
import { DetailRow as Row, LearnerRows } from "@/components/learners/learner-details";
import { ConfirmButton } from "@/components/confirm-button";
import { Flash } from "@/components/flash";
import { formatDate, formatMoney, parseId, niceName, niceTitle } from "@/lib/utils";
import { deleteLeadAction } from "../actions";

export const metadata: Metadata = { title: "Lead" };

/** Rows of a details card: a hairline between them, on an 8px rhythm. */
const ROWS = "divide-y divide-border [&>div]:py-2";

export default async function LeadPage({ params }: PageProps<"/leads/[id]">) {
  const session = await requirePermission("leads.view");
  const id = parseId((await params).id);
  if (!Number.isInteger(id)) notFound();
  const lead = await getLead(session, id);
  if (!lead) notFound();

  const [options, timeline] = await Promise.all([getOptions(), getLeadActivities(id)]);
  const stages = options.stages.map((s) => ({ id: s.id, name: s.name, kind: s.kind }));
  const canEdit = session.can("leads.edit");
  const canLog = session.can("activities.manage");
  const canDelete = session.can("activities.delete");
  // A kind with a date is a follow-up; one without is a note. Each card only offers its own.
  const followUpKinds = options.activityTypes.filter((t) => t.hasDate);
  const noteKinds = options.activityTypes.filter((t) => !t.hasDate);
  const openFollowUps = timeline.filter(isOpenFollowUp).sort((a, b) => a.startsAt!.getTime() - b.startsAt!.getTime() || a.id - b.id);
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
            {canEdit && <ButtonLink href={`/leads/${id}/edit`} variant="secondary">Edit</ButtonLink>}
            {session.can("leads.delete") && (
              <form action={deleteLeadAction.bind(null, id)}>
                <ConfirmButton message={`Delete the lead for ${lead.learner}? This cannot be undone.`} variant="danger-outline">Delete</ConfirmButton>
              </form>
            )}
          </>
        }
      />

      <div className="lead-grid">
        <Panel id="student" area="student" className="flex flex-col">
          <CardHead
            panel="student"
            icon={User}
            title={lead.kind === "professional" ? "Professional Information" : "Student Information"}
            sub="Basic details about the lead"
            action={canEdit && <ButtonLink href={`/leads/${id}/edit`} variant="secondary" size="sm"><Pencil size={13} aria-hidden /> Edit<span className="sr-only"> lead details</span></ButtonLink>}
          />
          <dl className={ROWS}>
            <LearnerRows l={lead} />
          </dl>
          {session.can("learners.view") && (
            <Link href={`/learners/${lead.learnerId}`} className="mt-auto inline-flex items-center gap-1 self-start rounded pt-3 text-xs font-semibold text-brand hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand">
              Open learner profile <ArrowUpRight size={13} aria-hidden />
            </Link>
          )}
        </Panel>

        <Panel id="lead-details" area="lead">
          <CardHead panel="lead-details" icon={Layers} title="Lead Details" sub="Admission and program information" />
          <dl className={ROWS}>
            <Row label="Status">
              {canEdit ? <StageSelect key={lead.stageId} leadId={id} stageId={lead.stageId} stages={stages} /> : <StageBadge name={lead.stage} kind={lead.stageKind} />}
              {lead.stageKind === "lost" && lead.lostReason && <span className="ml-2 text-xs text-muted-foreground">({lead.lostReason})</span>}
            </Row>
            <Row label="Source">{lead.source}</Row>
            {lead.referredBy && <Row label="Referred by">{lead.referredBy}</Row>}
            <Row label="Program">{lead.program}</Row>
            <Row label="Counsellor">{lead.owner}</Row>
            <Row label="Lead date"><span className="tabular-nums">{formatDate(lead.createdAt)}</span></Row>
            <Row label="Remarks">{lead.remarks}</Row>
          </dl>
        </Panel>

        <Panel id="program-fees" area="fees">
          <CardHead panel="program-fees" icon={Wallet} title="Program & Fees" sub="Batch and pricing" />
          <dl className={ROWS}>
            <Row label="Batch">{lead.batch}</Row>
            <Row label="Course fee">{lead.courseFee ? <span className="tabular-nums">{formatMoney(lead.courseFee)}</span> : null}</Row>
            <Row label="Discount">{discount && <span className="tabular-nums">{discount}</span>}</Row>
            <Row label="Final fee">{lead.finalFee ? <strong className="tabular-nums">{formatMoney(lead.finalFee)}</strong> : null}</Row>
            <Row label="Expected enrolment">{lead.expectedCloseDate ? <span className="tabular-nums">{formatDate(lead.expectedCloseDate)}</span> : null}</Row>
          </dl>
        </Panel>

        <div className="lead-side">
          <ProgressCard stages={stages} current={{ id: lead.stageId, name: lead.stage, kind: lead.stageKind }} />
          <FollowUpCard leadId={id} open={openFollowUps} kinds={followUpKinds} titles={options.followUpTitles} canLog={canLog} canDelete={canDelete} />
          <NotesCard leadId={id} notes={timeline.filter(isNote)} kinds={noteKinds} canLog={canLog} canDelete={canDelete} />
        </div>

        <ActivityLogCard leadId={id} entries={timeline} canLog={canLog} canDelete={canDelete} />
      </div>
    </>
  );
}
