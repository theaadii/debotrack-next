import { parseId } from "@/lib/utils";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { requirePermission } from "@/lib/auth";
import { getOptions } from "@/server/options";
import { savedOwner } from "@/server/learner-service";
import { getLearner } from "@/server/learners";
import { Card } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/page";
import { ActionForm } from "@/components/forms";
import { LearnerFields } from "@/components/learners/learner-fields";
import { updateLearnerAction } from "../../actions";
import { VersionField } from "@/components/version-field";
import { versionOf } from "@/server/version";

export const metadata: Metadata = { title: "Edit learner" };

export default async function EditLearnerPage({ params }: PageProps<"/learners/[id]/edit">) {
  const session = await requirePermission("learners.manage");
  const id = parseId((await params).id);
  if (!Number.isInteger(id)) notFound();
  const [learner, options] = await Promise.all([getLearner(session, id), getOptions()]);
  if (!learner) notFound();
  const { ownerBarred, ownerValue, currentOwner } = await savedOwner(learner.ownerId, learner.owner);

  return (
    <>
      <PageHeader title={`Edit · ${learner.name}`} back={`/learners/${id}`} crumbs={[{ label: "Learners", href: "/learners" }, { label: learner.name, href: `/learners/${id}` }, { label: "Edit" }]} />
      <Card>
        <ActionForm action={updateLearnerAction.bind(null, id)} submitLabel="Save changes" cancelHref={`/learners/${id}`}>
          <VersionField value={versionOf("learner", learner)} />
          <LearnerFields editingId={id}
            currentOwner={currentOwner} ownerBarred={ownerBarred}
            colleges={options.colleges}
            degrees={options.degrees}
            branches={options.branches}
            counsellors={session.user.viewScope === "all" ? options.counsellors : undefined}
            d={{ name: learner.name, phone: learner.phones.join(", "), email: learner.emails.join(", "), college_id: learner.collegeId ? String(learner.collegeId) : "", company: learner.company ?? "", work_designation: learner.workDesignation ?? "", experience_years: learner.experienceYears ?? "", branch: learner.branch ?? "", year: learner.year ? String(learner.year) : "", city: learner.city ?? "", qualification: learner.qualification ?? "", kind: learner.kind, owner_id: ownerValue }}
          />
        </ActionForm>
      </Card>
    </>
  );
}
