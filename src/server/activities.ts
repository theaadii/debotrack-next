import "server-only";
import { count, desc, eq, sql } from "drizzle-orm";
import { db } from "@/db";
import { activities, activityTypes, leads, learners, users } from "@/db/schema";
import type { Session } from "@/lib/auth";
import { istDay, istToday } from "./scope";

export const ACTIVITY_TABS = [
  { key: "today", label: "Today" },
  { key: "overdue", label: "Overdue" },
  { key: "upcoming", label: "Upcoming" },
  { key: "done", label: "Done" },
  { key: "all", label: "All" },
] as const;
export type ActivityTab = (typeof ACTIVITY_TABS)[number]["key"];

/** A page of planned follow-ups: logged by a person with a date (an activity kind "with a date" in Settings). */
export async function listActivities(session: Session, tab: ActivityTab, page: number, pageSize: number) {
  const day = istDay(activities.startsAt);
  const planned = sql`${activities.type} = 'user' and ${activities.startsAt} is not null`;
  const where =
    tab === "today" ? sql`${planned} and not ${activities.done} and ${day} = ${istToday}`
    : tab === "overdue" ? sql`${planned} and not ${activities.done} and ${activities.startsAt} < now() and ${day} < ${istToday}`
    : tab === "upcoming" ? sql`${planned} and not ${activities.done} and ${day} > ${istToday}`
    : tab === "done" ? sql`${planned} and ${activities.done}`
    : planned;
  const own = session.user.viewScope === "own" ? sql`and (${leads.ownerId} = ${session.user.id} or ${activities.userId} = ${session.user.id})` : sql``;
  const cond = sql`${where} ${own}`;

  const [rows, [{ total } = { total: 0 }]] = await Promise.all([
    db
      .select({ id: activities.id, kind: activityTypes.name, title: activities.title, comment: activities.comment, startsAt: activities.startsAt, done: activities.done, leadId: leads.id, learner: learners.name, user: users.name })
      .from(activities)
      .leftJoin(leads, eq(leads.id, activities.leadId))
      .leftJoin(learners, eq(learners.id, sql`coalesce(${activities.learnerId}, ${leads.learnerId})`))
      .leftJoin(users, eq(users.id, activities.userId))
      .leftJoin(activityTypes, eq(activityTypes.id, activities.typeId))
      .where(cond)
      .orderBy(tab === "done" || tab === "all" ? desc(activities.startsAt) : sql`${activities.startsAt} asc`, desc(activities.id))
      .limit(pageSize)
      .offset((page - 1) * pageSize),
    // The count needs leads too: "own work only" looks at the lead's owner.
    db.select({ total: count() }).from(activities).leftJoin(leads, eq(leads.id, activities.leadId)).where(cond),
  ]);
  return { rows, total };
}
