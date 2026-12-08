import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { requireSession } from "@/lib/auth";
import { canRollYears, rolloverList } from "@/server/year-rollover";
import { rolloverCycle } from "@/lib/year-rollover";
import { Card } from "@/components/ui/card";
import { EmptyState, PageHeader } from "@/components/ui/page";
import { YearUpdateList } from "@/components/learners/year-update-list";
import { rollYearsAction } from "./actions";

export const metadata: Metadata = { title: "Update year of study" };

export default async function YearUpdatePage() {
  const session = await requireSession();
  if (!canRollYears(session)) redirect("/forbidden");
  await connection(); // today's date is read below (and in rolloverList); wait for a real request first
  const open = rolloverCycle() !== null;
  const rows = open ? await rolloverList(session) : [];

  return (
    <>
      <PageHeader
        title="Update year of study?"
        subtitle="Students move up one year each June. Tick who should move; the rest can keep their year."
        back="/dashboard"
        crumbs={[{ label: "Dashboard", href: "/dashboard" }, { label: "Update year of study" }]}
      />
      {rows.length === 0 ? (
        <Card><EmptyState title={open ? "Everyone is up to date" : "Nothing to update right now"} hint={open ? "Every student has been moved up or kept this year." : "This opens each year from 15 June to 31 July."} /></Card>
      ) : (
        <YearUpdateList rows={rows} apply={rollYearsAction} />
      )}
    </>
  );
}
