"use server";

import { revalidatePath } from "next/cache";
import { requireSession } from "@/lib/auth";
import { bulkIds, type BulkResult } from "@/lib/list-params";
import { applyRollover } from "@/server/year-rollover";

/** "up": move the ticked students to the next year of study. "keep": leave their year as it is and stop asking this year. */
export async function rollYearsAction(mode: "up" | "keep", rawIds: unknown): Promise<BulkResult> {
  const session = await requireSession();
  const ids = bulkIds(rawIds);
  if (ids.length === 0) return { ok: false, error: "Nothing is selected." };
  const res = await applyRollover(session, ids, mode === "keep" ? "keep" : "up");
  if (!res.ok) return res;
  revalidatePath("/learners/year-update");
  revalidatePath("/learners");
  revalidatePath("/dashboard");
  return { ok: true, count: res.count };
}
