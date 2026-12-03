import "server-only";
import { eq, sql, type AnyColumn, type SQL } from "drizzle-orm";
import { IST } from "@/lib/utils";
import type { Session } from "@/lib/auth";
import { leads, learners } from "@/db/schema";

/** Roles with "own" scope only see the enquiries / learners assigned to them. */
export function leadScope(session: Session): SQL | undefined {
  return session.user.viewScope === "own" ? eq(leads.ownerId, session.user.id) : undefined;
}

/** "Own" scope reaches a learner they look after, or one of whose leads is theirs (e.g. a lead reassigned to them). */
export function learnerScope(session: Session): SQL | undefined {
  if (session.user.viewScope !== "own") return undefined;
  const me = session.user.id;
  // Table names spelled out: in a query without joins Drizzle drops them from columns inside the subquery.
  return sql`(${learners.ownerId} = ${me} or exists (select 1 from ${leads} where ${leads}.learner_id = ${learners}.id and ${leads}.owner_id = ${me}))`;
}

/** Deleting a learner stays with the person who looks after them. */
export function ownedLearnerScope(session: Session): SQL | undefined {
  return session.user.viewScope === "own" ? eq(learners.ownerId, session.user.id) : undefined;
}

export { IST as TZ } from "@/lib/utils";

/** A timestamp column's calendar day in IST, the day the app shows (date filters must compare the same day). */
export const istDay = (col: AnyColumn) => sql`(${col} at time zone ${IST})::date`;
/** Today in IST, for comparing date columns such as a quote's expiry. */
export const istToday = sql`(now() at time zone ${IST})::date`;
