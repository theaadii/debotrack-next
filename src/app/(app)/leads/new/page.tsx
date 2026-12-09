import type { Metadata } from "next";
import { requirePermission } from "@/lib/auth";
import { getOptions } from "@/server/options";
import { getLearner } from "@/server/learners";
import { PageHeader } from "@/components/ui/page";
import { LeadForm, type LeadFormValues } from "@/components/leads/lead-form";
import { createLeadAction } from "../actions";

export const metadata: Metadata = { title: "Create lead" };

export default async function NewLeadPage({ searchParams }: PageProps<"/leads/new">) {
  const session = await requirePermission("leads.create");
  const options = await getOptions();
  const learnerId = Number((await searchParams).learner);

  // "Create enquiry" from a learner's profile: start with that learner's details filled in.
  let initial: LeadFormValues = {};
  let linked = false;
  if (Number.isInteger(learnerId) && learnerId > 0) {
    const l = await getLearner(session, learnerId);
    if (l) {
      linked = true;
      initial = {
        learner_id: String(l.id), name: l.name, phone: l.phones.join(", "), email: l.emails.join(", "),
        kind: l.kind, college_id: l.collegeId ? String(l.collegeId) : "", company: l.company ?? "",
        work_designation: l.workDesignation ?? "", experience_years: l.experienceYears === null ? "" : String(l.experienceYears),
        branch: l.branch ?? "", year: l.year ? String(l.year) : "", city: l.city ?? "", qualification: l.qualification ?? "",
      };
    }
  }

  return (
    <>
      <PageHeader title="Create lead" back="/leads" crumbs={[{ label: "Dashboard", href: "/dashboard" }, { label: "Leads", href: "/leads" }, { label: "Create" }]} />
      <LeadForm action={createLeadAction} options={options} initial={initial} linkedLearner={linked} canPickOwner={session.user.viewScope === "all"} meId={session.user.id} submitLabel="Save lead" cancelHref="/leads" />
    </>
  );
}
