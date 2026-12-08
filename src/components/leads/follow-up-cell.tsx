import Link from "next/link";
import { Blank } from "@/components/ui/blank";
import { cn, formatDate } from "@/lib/utils";

type Next = { startsAt: Date; when: "overdue" | "today" | "upcoming" };

const CUE = { overdue: "Overdue", today: "Today", upcoming: "" } as const;

/**
 * Leads table, "Follow up": the next open follow-up's date (overdue / today also said in words, not just colour) or "Add follow-up".
 * Both open the lead page: the activity log for an existing one (where it can be marked done), the plan form for a new one.
 * Without the right to manage activities it is plain text (the date) or N/A.
 */
export function FollowUpCell({ leadId, learner, next, canLog }: { leadId: number; learner: string; next?: Next; canLog: boolean }) {
  if (!next) {
    if (!canLog) return <Blank />;
    return <Action href={`/leads/${leadId}?followup=1`} learner={learner}>Add follow-up</Action>;
  }
  const tone = next.when === "overdue" ? "text-danger" : next.when === "today" ? "text-brand" : "";
  const text = <>{formatDate(next.startsAt)}{CUE[next.when] && <> · {CUE[next.when]}</>}</>;
  if (!canLog) return <span className={cn("tabular-nums", next.when !== "upcoming" && "font-semibold", tone)}>{text}</span>;
  return (
    <Action href={`/leads/${leadId}#activity-log`} learner={learner} className={cn("tabular-nums", tone)}>
      {text}
    </Action>
  );
}

function Action({ href, learner, className, children }: { href: string; learner: string; className?: string; children: React.ReactNode }) {
  return (
    <Link href={href} className={cn("inline-block rounded py-1 text-sm font-semibold text-brand hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand", className)}>
      {children}<span className="sr-only"> for {learner}</span>
    </Link>
  );
}
