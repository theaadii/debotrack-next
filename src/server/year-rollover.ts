import "server-only";
import { and, asc, count, eq, gte, inArray, isNull, lt, lte, or } from "drizzle-orm";
import { db } from "@/db";
import { colleges, learners } from "@/db/schema";
import type { Session } from "@/lib/auth";
import { ADMIN_LEVEL } from "@/lib/permissions";
import { learnerScope } from "@/server/scope";
import { cycleStart, nextYear, rolloverCycle } from "@/lib/year-rollover";

/** Only the Super Admin and Administrator levels move students up a year (and they must be allowed to edit learners). */
export const canRollYears = (s: Session) => s.user.level <= ADMIN_LEVEL && s.can("learners.manage");

/** Students still to look at this cycle: in 1st-5th year, not yet moved or kept this year, and added before the window opened. */
function pending(session: Session, cycle: number) {
  return and(
    eq(learners.kind, "student"),
    gte(learners.year, 1),
    lte(learners.year, 5),
    or(isNull(learners.yearRolledIn), lt(learners.yearRolledIn, cycle)),
    lt(learners.createdAt, cycleStart(cycle)),
    learnerScope(session),
  );
}

/** How many students are waiting, or null when the notice shouldn't show (outside the window, not allowed, or nobody left). */
export async function rolloverDue(session: Session): Promise<number | null> {
  const cycle = rolloverCycle();
  if (cycle === null || !canRollYears(session)) return null;
  const [row] = await db.select({ n: count() }).from(learners).where(pending(session, cycle));
  return row && row.n > 0 ? row.n : null;
}

export async function rolloverList(session: Session) {
  const cycle = rolloverCycle();
  if (cycle === null || !canRollYears(session)) return [];
  return db
    .select({ id: learners.id, name: learners.name, year: learners.year, college: colleges.name })
    .from(learners)
    .leftJoin(colleges, eq(colleges.id, learners.collegeId))
    .where(pending(session, cycle))
    .orderBy(asc(learners.year), asc(learners.name), asc(learners.id));
}

/** Moves the chosen students up a year ("up") or marks them as already right ("keep"). Only students still pending are touched, so a repeat does nothing. */
export async function applyRollover(session: Session, ids: number[], mode: "up" | "keep") {
  const cycle = rolloverCycle();
  if (cycle === null) return { ok: false as const, error: "The yearly update is only open from 15 June to 31 July." };
  if (!canRollYears(session)) return { ok: false as const, error: "You don't have permission to update years of study." };
  const todo = await db.select({ id: learners.id, year: learners.year }).from(learners).where(and(inArray(learners.id, ids), pending(session, cycle)));
  const byYear = Map.groupBy(todo, (t) => t.year!);
  let changed = 0;
  await db.transaction(async (tx) => {
    for (const [year, group] of byYear) {
      // Same conditions again (and the year as read): a student edited or handled since the read is left alone.
      const done = await tx
        .update(learners)
        .set({ ...(mode === "up" ? { year: nextYear(year) } : {}), yearRolledIn: cycle, updatedAt: new Date() })
        .where(and(inArray(learners.id, group.map((t) => t.id)), eq(learners.year, year), pending(session, cycle)))
        .returning({ id: learners.id });
      changed += done.length;
    }
  });
  return { ok: true as const, count: changed };
}
