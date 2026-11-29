import { ButtonLink } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState, PageHeader } from "@/components/ui/page";

/** A bad link, or a record that was deleted or isn't yours to see: shown inside the app, with a way back. */
export default function NotFound() {
  return (
    <>
      <PageHeader title="Not found" crumbs={[{ label: "Dashboard", href: "/dashboard" }, { label: "Not found" }]} />
      <Card>
        <EmptyState
          title="This page doesn't exist"
          hint="The link may be wrong, or the record was deleted or belongs to another counsellor."
          action={<ButtonLink href="/dashboard">Back to the dashboard</ButtonLink>}
        />
      </Card>
    </>
  );
}
