import "server-only";
import { cache } from "react";
import { asc, eq, or, sql } from "drizzle-orm";
import { db } from "@/db";
import { canBeCounsellor } from "@/lib/permissions";
import { educationLists } from "./learner-service";
import { activityTypes, batches, colleges, designations, followUpTitles, leads, leadSources, learners, pipelineStages, programs, quotes, roles, users } from "@/db/schema";

/** Everything the enquiry forms and filters need to offer as choices. Cached for the request. */
export const getOptions = cache(async () => {
  const [stages, sources, activityKinds, titleRows, programRows, allProgramRows, batchRows, collegeRows, people, lists, roles_] = await Promise.all([
    db.select().from(pipelineStages).orderBy(asc(pipelineStages.sortOrder)),
    db.select().from(leadSources).orderBy(asc(leadSources.sortOrder), asc(leadSources.id)),
    db.select().from(activityTypes).orderBy(asc(activityTypes.sortOrder), asc(activityTypes.id)),
    db.select().from(followUpTitles).orderBy(asc(followUpTitles.sortOrder), asc(followUpTitles.id)),
    db.select().from(programs).where(eq(programs.status, "active")).orderBy(asc(programs.name)),
    db.select({ id: programs.id, name: programs.name }).from(programs).orderBy(asc(programs.name)),
    db.select().from(batches).orderBy(asc(batches.startDate), asc(batches.name)),
    db.select({ id: colleges.id, name: colleges.name }).from(colleges).orderBy(asc(colleges.name)),
    db
      .select({ id: users.id, name: users.name, role: roles.name, level: roles.level, active: users.active })
      .from(users)
      .innerJoin(roles, eq(roles.id, users.roleId))
      // Active people, and anyone else who still owns something (so every owner can be filtered by).
      .where(or(eq(users.active, true), sql`exists (select 1 from ${leads} where ${leads.ownerId} = ${users.id}) or exists (select 1 from ${learners} where ${learners.ownerId} = ${users.id}) or exists (select 1 from ${quotes} where ${quotes.ownerId} = ${users.id})`))
      .orderBy(asc(users.name)),
    educationLists(),
    db.select({ name: designations.name, hasBranch: designations.hasBranch }).from(designations).orderBy(asc(designations.sortOrder), asc(designations.id)),
  ]);

  return {
    stages,
    sources,
    activityTypes: activityKinds,
    /** The titles offered on a note or a task, in Settings order. */
    followUpTitles: titleRows.map((t) => ({ name: t.name, forNote: t.forNote, forTask: t.forTask })),
    /** Every program whatever its status, for the filters: a completed program's leads must still be filterable. */
    allPrograms: allProgramRows.map((p) => ({ id: p.id, name: p.name })),
    programs: programRows.map((p) => ({
      id: p.id,
      name: p.name,
      batches: batchRows
        .filter((b) => b.programId === p.id)
        .map((b) => ({ id: b.id, name: b.name, fee: Number(b.fee), startDate: b.startDate })),
    })),
    colleges: collegeRows,
    ...lists,
    /** Connection roles (HOD, Principal…) and whether each one belongs to a branch. */
    designations: roles_,
    /** Who a lead, learner or quote can be given to: active Administrators and Counsellors (level 2 or 3). For the pickers only. */
    counsellors: people.filter((p) => p.active && canBeCounsellor(p.level)).map(({ id, name, role, level }) => ({ id, name, role, level })),
    /** Everyone who owns anything, the Super Admin and switched-off sign-ins included, so older data can still be filtered by owner. For the filters and their chips only. */
    owners: people.map((p) => ({ id: p.id, name: p.active ? p.name : `${p.name} (disabled)` })),
  };
});

export type Options = Awaited<ReturnType<typeof getOptions>>;
