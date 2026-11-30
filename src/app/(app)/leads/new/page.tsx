import type { Metadata } from "next";
import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { learners } from "@/db/schema";
import { requirePermission } from "@/lib/auth";
import { getOptions } from "@/server/options";
import { learnerScope } from "@/server/scope";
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
    const [l] = await db
      .select({ l: learners })
      .from(learners)
      .where(and(eq(learners.id, learnerId), learnerScope(session)))
      .limit(1);
    if (l) {
      linked = true;
      initial = {
        learner_id: String(l.l.id), name: l.l.name, phone: l.l.phones.join(", "), email: l.l.emails.join(", "),
        kind: l.l.kind, college_id: l.l.collegeId ? String(l.l.collegeId) : "", company: l.l.company ?? "",
        work_designation: l.l.workDesignation ?? "", experience_years: l.l.experienceYears === null ? "" : String(l.l.experienceYears),
        branch: l.l.branch ?? "", year: l.l.year ? String(l.l.year) : "", city: l.l.city ?? "", qualification: l.l.qualification ?? "",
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
