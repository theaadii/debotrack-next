import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { ArrowUpRight, Layers, User, Wallet } from "lucide-react";
import { requirePermission } from "@/lib/auth";
import { getLead, getLeadActivities } from "@/server/leads";
import { getOptions } from "@/server/options";
import { ButtonLink } from "@/components/ui/button";
import { PageHeader } from "@/components/ui/page";
import { StageSelect } from "@/components/leads/stage-select";
import { StageBadge } from "@/components/stage-badge";
import { CardHead, FollowUpCard, Panel, ProgressCard, isNote, isOpenFollowUp } from "@/components/leads/lead-cards";
import { ActivityLogCard } from "@/components/leads/activity-log-card";
import { NotesCard } from "@/components/leads/notes-card";
import { DetailRow as Row, LearnerRows } from "@/components/learners/learner-details";
import { ConfirmButton } from "@/components/confirm-button";
import { Flash } from "@/components/flash";
import { formatDate, formatMoney, parseId, niceName } from "@/lib/utils";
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
  // A kind with a date is a task; one without is a note.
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

      {/* From xl, spare height goes to the log's row only, so Notes and the Activity Log end on the same line. */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3 xl:grid-rows-[auto_auto_1fr]">
        <Panel id="student" className="flex flex-col md:row-span-2">
          <CardHead
            panel="student"
            icon={User}
            title={lead.kind === "professional" ? "Professional Information" : "Student Information"}
            sub="Basic details about the lead"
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

        <Panel id="lead-details">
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

        <Panel id="program-fees">
          <CardHead panel="program-fees" icon={Wallet} title="Program & Fees" sub="Batch and pricing" />
          <dl className={ROWS}>
            <Row label="Batch">{lead.batch}</Row>
            {/* Only what was filled in: every one of these is a lead column set from the lead form or an import, but most leads have no fee or date yet. */}
            {lead.courseFee && <Row label="Course fee"><span className="tabular-nums">{formatMoney(lead.courseFee)}</span></Row>}
            {discount && <Row label="Discount"><span className="tabular-nums">{discount}</span></Row>}
            {lead.finalFee && <Row label="Final fee"><strong className="tabular-nums">{formatMoney(lead.finalFee)}</strong></Row>}
            {lead.expectedCloseDate && <Row label="Expected enrolment"><span className="tabular-nums">{formatDate(lead.expectedCloseDate)}</span></Row>}
          </dl>
        </Panel>

        <div className="contents xl:col-start-3 xl:row-span-3 xl:row-start-1 xl:flex xl:flex-col xl:gap-4">
          <ProgressCard stages={stages} current={{ id: lead.stageId, name: lead.stage, kind: lead.stageKind }} />
          <FollowUpCard leadId={id} open={openFollowUps} kinds={options.activityTypes} titles={options.followUpTitles} canLog={canLog} canDelete={canDelete} />
          <NotesCard leadId={id} notes={timeline.filter(isNote)} kinds={noteKinds} titles={options.followUpTitles} taskOpen={openFollowUps.length > 0} canLog={canLog} canDelete={canDelete} />
        </div>

        <ActivityLogCard leadId={id} entries={timeline} canLog={canLog} canDelete={canDelete} />
      </div>
    </>
  );
}
