import { niceName, parseId } from "@/lib/utils";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { requirePermission } from "@/lib/auth";
import { getLead } from "@/server/leads";
import { getOptions } from "@/server/options";
import { savedOwner } from "@/server/learner-service";
import { withClosedChoice } from "@/server/programs";
import { PageHeader } from "@/components/ui/page";
import { LeadForm, type LeadFormValues } from "@/components/leads/lead-form";
import { updateLeadAction } from "../../actions";
import { versionOf } from "@/server/version";

export const metadata: Metadata = { title: "Edit lead" };

export default async function EditLeadPage({ params }: PageProps<"/leads/[id]/edit">) {
  const session = await requirePermission("leads.edit");
  const id = parseId((await params).id);
  if (!Number.isInteger(id)) notFound();
  const lead = await getLead(session, id);
  if (!lead) notFound();
  const options = await getOptions();
  const { ownerBarred, ownerValue, currentOwner } = await savedOwner(lead.ownerId, lead.owner);
  const list = await withClosedChoice(options.programs, lead.programId, lead.batchId);

  const initial: LeadFormValues = {
    name: lead.learner, phone: lead.phones.join(", "), email: lead.emails.join(", "),
    kind: lead.kind, college_id: lead.collegeId ? String(lead.collegeId) : "", company: lead.company ?? "", work_designation: lead.workDesignation ?? "", experience_years: lead.experienceYears === null ? "" : String(lead.experienceYears), branch: lead.branch ?? "",
    year: lead.year ? String(lead.year) : "", city: lead.city ?? "", qualification: lead.qualification ?? "",
    source_id: lead.sourceId ? String(lead.sourceId) : "", referred_by: lead.referredBy ?? "", owner_id: ownerValue,
    expected_close_date: lead.expectedCloseDate ?? "", program_id: lead.programId ? String(lead.programId) : "", batch_id: lead.batchId ? String(lead.batchId) : "",
    discount_type: lead.discountType ?? "", discount_value: lead.discountValue ? String(Number(lead.discountValue)) : "", remarks: lead.remarks ?? "",
  };

  return (
    <>
      <PageHeader title={`Edit · ${niceName(lead.learner)}`} back={`/leads/${id}`} crumbs={[{ label: "Leads", href: "/leads" }, { label: niceName(lead.learner), href: `/leads/${id}` }, { label: "Edit" }]} />
      <LeadForm version={versionOf("lead", lead)} learnerId={lead.learnerId} action={updateLeadAction.bind(null, id)} options={{ ...options, programs: list }} initial={initial} saved={{ batchId: initial.batch_id ?? "", courseFee: lead.courseFee === null ? null : Number(lead.courseFee) }} canPickOwner={session.user.viewScope === "all"} meId={session.user.id} currentOwner={currentOwner} ownerBarred={ownerBarred} submitLabel="Save changes" cancelHref={`/leads/${id}`} />
    </>
  );
}
