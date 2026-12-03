import { niceName, parseId } from "@/lib/utils";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { requirePermission } from "@/lib/auth";
import { getLead } from "@/server/leads";
import { getOptions } from "@/server/options";
import { PageHeader } from "@/components/ui/page";
import { LeadForm, type LeadFormValues } from "@/components/leads/lead-form";
import { db } from "@/db";
import { batches, leads, programs } from "@/db/schema";
import { eq } from "drizzle-orm";
import { updateLeadAction } from "../../actions";

export const metadata: Metadata = { title: "Edit lead" };

export default async function EditLeadPage({ params }: PageProps<"/leads/[id]/edit">) {
  const session = await requirePermission("leads.edit");
  const id = parseId((await params).id);
  if (!Number.isInteger(id)) notFound();
  const lead = await getLead(session, id);
  if (!lead) notFound();
  const options = await getOptions();
  const [raw] = await db.select({ programId: leads.programId, batchId: leads.batchId, sourceId: leads.sourceId }).from(leads).where(eq(leads.id, id)).limit(1);

  // The form only lists active programs and batches. Keep this lead's own ones selectable even after they close,
  // otherwise the select falls back to "None" and saving would silently drop the batch and its fee.
  const list = options.programs.map((p) => ({ ...p, batches: [...p.batches] }));
  if (raw?.programId && !list.some((p) => p.id === raw.programId)) {
    const [p] = await db.select({ name: programs.name }).from(programs).where(eq(programs.id, raw.programId)).limit(1);
    if (p) list.push({ id: raw.programId, name: `${p.name} (closed)`, batches: [] });
  }
  const own = list.find((p) => p.id === raw?.programId);
  if (raw?.batchId && own && !own.batches.some((b) => b.id === raw.batchId)) {
    const [b] = await db.select().from(batches).where(eq(batches.id, raw.batchId)).limit(1);
    if (b) own.batches.push({ id: b.id, name: `${b.name} (closed)`, fee: Number(b.fee), startDate: b.startDate });
  }

  const initial: LeadFormValues = {
    name: lead.learner, phone: lead.phones.join(", "), email: lead.emails.join(", "),
    kind: lead.kind, college_id: lead.collegeId ? String(lead.collegeId) : "", company: lead.company ?? "", work_designation: lead.workDesignation ?? "", experience_years: lead.experienceYears === null ? "" : String(lead.experienceYears), branch: lead.branch ?? "",
    year: lead.year ? String(lead.year) : "", city: lead.city ?? "", qualification: lead.qualification ?? "",
    source_id: raw?.sourceId ? String(raw.sourceId) : "", referred_by: lead.referredBy ?? "", owner_id: lead.ownerId ? String(lead.ownerId) : "",
    expected_close_date: lead.expectedCloseDate ?? "", program_id: raw?.programId ? String(raw.programId) : "", batch_id: raw?.batchId ? String(raw.batchId) : "",
    discount_type: lead.discountType ?? "", discount_value: lead.discountValue ? String(Number(lead.discountValue)) : "", remarks: lead.remarks ?? "",
  };

  return (
    <>
      <PageHeader title={`Edit · ${niceName(lead.learner)}`} back={`/leads/${id}`} crumbs={[{ label: "Leads", href: "/leads" }, { label: niceName(lead.learner), href: `/leads/${id}` }, { label: "Edit" }]} />
      <LeadForm learnerId={lead.learnerId} action={updateLeadAction.bind(null, id)} options={{ ...options, programs: list }} initial={initial} saved={{ batchId: initial.batch_id ?? "", courseFee: lead.courseFee === null ? null : Number(lead.courseFee) }} canPickOwner={session.user.viewScope === "all"} meId={session.user.id} currentOwner={lead.ownerId && lead.owner ? { id: lead.ownerId, name: lead.owner } : null} submitLabel="Save changes" cancelHref={`/leads/${id}`} />
    </>
  );
}
