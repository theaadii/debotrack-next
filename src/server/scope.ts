import "server-only";
import { eq, sql, type AnyColumn, type SQL } from "drizzle-orm";
import { IST } from "@/lib/utils";
import type { Session } from "@/lib/auth";
import { leads, learners } from "@/db/schema";

/** Roles with "own" scope only see the enquiries / learners assigned to them. */
export function leadScope(session: Session): SQL | undefined {
  return session.user.viewScope === "own" ? eq(leads.ownerId, session.user.id) : undefined;
}

export function learnerScope(session: Session): SQL | undefined {
  return session.user.viewScope === "own" ? eq(learners.ownerId, session.user.id) : undefined;
}

export { IST as TZ } from "@/lib/utils";

/** A timestamp column's calendar day in IST, the day the app shows (date filters must compare the same day). */
export const istDay = (col: AnyColumn) => sql`(${col} at time zone ${IST})::date`;
/** Today in IST, for comparing date columns such as a quote's expiry. */
export const istToday = sql`(now() at time zone ${IST})::date`;
