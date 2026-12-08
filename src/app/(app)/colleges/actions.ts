"use server";

import { revalidatePath } from "next/cache";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { colleges } from "@/db/schema";
import { requireSession } from "@/lib/auth";
import { bulkIds } from "@/lib/list-params";
import { setCollegeDegrees } from "@/server/colleges";

/** Replaces the degrees a college offers with the ticked ones. Whoever can edit colleges, or the degree lists, may do it. */
export async function mapDegreesAction(collegeId: number, rawIds: unknown): Promise<{ ok: boolean; error?: string }> {
  const session = await requireSession();
  if (!session.can("learners.manage") && !session.can("settings.pipeline")) return { ok: false, error: "You don't have permission to change this." };
  const [college] = await db.select({ id: colleges.id }).from(colleges).where(eq(colleges.id, collegeId)).limit(1);
  if (!college) return { ok: false, error: "This college no longer exists." };
  const asked = bulkIds(rawIds);
  await db.transaction((tx) => setCollegeDegrees(tx, collegeId, asked));
  revalidatePath("/colleges");
  revalidatePath(`/colleges/${collegeId}`);
  revalidatePath("/settings/education");
  return { ok: true };
}
