import "server-only";
import { eq } from "drizzle-orm";
import type { DbOrTx, Tx } from "@/db";
import { db } from "@/db";
import { activities, leads, pipelineStages, users } from "@/db/schema";

/**
 * Every write to a lead goes through here (the lead form, the status dropdowns, bulk edit and import), so the title,
 * the close date and the history are the same whichever way it was changed. Call these inside a transaction.
 */

type NewLead = typeof leads.$inferInsert;
type StageRow = { id: number; name: string; kind: "open" | "won" | "lost" };

export const money = (n: number | null) => (n === null ? null : n.toFixed(2));

export const leadTitle = (program: string | null, batch: string | null, learner: string) =>
  batch ? `${program} · ${batch}` : (program ?? `${learner} - Enquiry`);

/** Logs an automatic entry on a lead's timeline; pass `q` to write inside a transaction. */
export async function logSystemActivity(leadId: number, userId: number | null, title: string, comment?: string, q: DbOrTx = db) {
  await q.insert(activities).values({ leadId, userId, type: "system", title, comment: comment ?? null, done: true });
}

/** What moving a lead to `stage` writes: open clears the close date and reason, won/lost close it, lost keeps a reason. */
export function stageChange(stage: StageRow, reason: string | null) {
  return { stageId: stage.id, closedAt: stage.kind === "open" ? null : new Date(), lostReason: stage.kind === "lost" ? reason : null };
}

/** The timeline note for a status change, e.g. "In Progress -> Lost (too expensive)". */
export function stageChangeNote(from: string, stage: StageRow, reason: string | null) {
  return `${from} → ${stage.name}${stage.kind === "lost" && reason ? ` (${reason})` : ""}`;
}

async function userName(q: DbOrTx, id: number | null) {
  if (!id) return "Unassigned";
  const [u] = await q.select({ name: users.name }).from(users).where(eq(users.id, id)).limit(1);
  return u?.name ?? "Unassigned";
}

/** Adds a lead and its first history entries; returns its id. */
export async function insertLead(tx: Tx, values: NewLead, by: { actorId: number; title: "Lead created" | "Lead imported" }): Promise<number> {
  const [row] = await tx.insert(leads).values(values).returning({ id: leads.id });
  await logSystemActivity(row!.id, by.actorId, by.title, undefined, tx);
  await logSystemActivity(row!.id, by.actorId, "Counsellor assigned", await userName(tx, values.ownerId ?? null), tx);
  return row!.id;
}

/** The saved values a change is compared with. */
export type LeadBefore = { id: number; stageId: number; ownerId: number | null; courseFee: string | null; finalFee: string | null };

/**
 * Changes a saved lead and writes down what moved: status, fee, counsellor. `moveTo` is ignored when it is the status
 * the lead already has. Returns false when there was nothing to change.
 */
export async function changeLead(
  tx: Tx,
  before: LeadBefore,
  change: { set?: Partial<NewLead>; moveTo?: StageRow | null; reason?: string | null; actorId: number; note?: string },
): Promise<boolean> {
  const moved = change.moveTo && change.moveTo.id !== before.stageId ? change.moveTo : null;
  const set: Partial<NewLead> = { ...change.set, ...(moved ? stageChange(moved, change.reason ?? null) : {}) };
  if (Object.keys(set).length === 0) return false;
  await tx.update(leads).set({ ...set, updatedAt: new Date() }).where(eq(leads.id, before.id));

  const log = (title: string, comment: string) => logSystemActivity(before.id, change.actorId, title, comment + (change.note ?? ""), tx);
  if (moved) {
    const [from] = await tx.select({ name: pipelineStages.name }).from(pipelineStages).where(eq(pipelineStages.id, before.stageId)).limit(1);
    await log("Status changed", stageChangeNote(from?.name ?? "?", moved, change.reason ?? null));
  }
  const fee = (final: string | null | undefined, course: string | null | undefined) => Number(final ?? course ?? 0);
  const was = fee(before.finalFee, before.courseFee);
  const now = fee(set.finalFee === undefined ? before.finalFee : set.finalFee, set.courseFee === undefined ? before.courseFee : set.courseFee);
  if (was !== now) await log("Fee changed", `Final fee ${was} → ${now}`);
  if (set.ownerId !== undefined && set.ownerId !== before.ownerId) await log("Counsellor changed", `${await userName(tx, before.ownerId)} → ${await userName(tx, set.ownerId)}`);
  return true;
}
