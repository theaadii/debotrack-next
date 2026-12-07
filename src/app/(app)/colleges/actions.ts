"use server";

import { revalidatePath } from "next/cache";
import { eq, inArray } from "drizzle-orm";
import { db } from "@/db";
import { collegeDegrees, colleges, degrees } from "@/db/schema";
import { requireSession } from "@/lib/auth";
import { bulkIds } from "@/lib/list-params";

/** Replaces the degrees a college offers with the ticked ones. Whoever can edit colleges, or the degree lists, may do it. */
export async function mapDegreesAction(collegeId: number, rawIds: unknown): Promise<{ ok: boolean; error?: string }> {
  const session = await requireSession();
  if (!session.can("learners.manage") && !session.can("settings.pipeline")) return { ok: false, error: "You don't have permission to change this." };
  const [college] = await db.select({ id: colleges.id }).from(colleges).where(eq(colleges.id, collegeId)).limit(1);
  if (!college) return { ok: false, error: "This college no longer exists." };
  const asked = bulkIds(rawIds);
  await db.transaction(async (tx) => {
    // Only degrees that still exist: one deleted meanwhile is simply left out.
    const ids = asked.length ? (await tx.select({ id: degrees.id }).from(degrees).where(inArray(degrees.id, asked))).map((d) => d.id) : [];
    await tx.delete(collegeDegrees).where(eq(collegeDegrees.collegeId, collegeId));
    if (ids.length) await tx.insert(collegeDegrees).values(ids.map((degreeId) => ({ collegeId, degreeId }))).onConflictDoNothing();
  });
  revalidatePath("/colleges");
  revalidatePath(`/colleges/${collegeId}`);
  revalidatePath("/settings/education");
  return { ok: true };
}
