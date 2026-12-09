import "server-only";
import { and, eq, inArray, sql } from "drizzle-orm";
import type { DbOrTx, Tx } from "@/db";
import { db } from "@/db";
import { activities, leads, learners, pipelineStages, users } from "@/db/schema";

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

/** Names for these counsellor ids in one query, so a loop over many leads doesn't look each one up (see `changeLead`'s `names`). */
export async function ownerNames(q: DbOrTx, ids: (number | null)[]): Promise<Map<number | null, string>> {
  const real = [...new Set(ids.filter((i): i is number => i !== null))];
  const rows = real.length ? await q.select({ id: users.id, name: users.name }).from(users).where(inArray(users.id, real)) : [];
  return new Map<number | null, string>([[null, "Unassigned"], ...rows.map((r) => [r.id, r.name] as [number, string])]);
}

/**
 * LOCK ORDER, everywhere: learners first (ascending id), then leads (ascending id). Anything that writes a lead and its
 * learner (lead edit, bulk edits, learner edit, import) calls this at the start of its transaction, so two of them can
 * never each hold what the other waits for. Never lock a lead and then reach for a learner.
 */
export async function lockLearnersThenLeads(tx: Tx, learnerIds: number[], leadIds: number[] = []) {
  const sorted = (ids: number[]) => [...new Set(ids)].sort((a, b) => a - b);
  const l = sorted(learnerIds), d = sorted(leadIds);
  if (l.length) await tx.select({ id: learners.id }).from(learners).where(inArray(learners.id, l)).orderBy(learners.id).for("update");
  if (d.length) await tx.select({ id: leads.id }).from(leads).where(inArray(leads.id, d)).orderBy(leads.id).for("update");
}

/**
 * The Leads and Learners lists must show the same counsellor, so a lead's counsellor is copied onto its learner
 * (the last write wins). The caller has already locked the learner (`lockLearnersThenLeads`).
 */
async function learnerFollows(tx: Tx, learnerId: number, ownerId: number | null) {
  await tx.update(learners).set({ ownerId, updatedAt: new Date() }).where(and(eq(learners.id, learnerId), sql`${learners.ownerId} is distinct from ${ownerId}::int`));
}

/**
 * A learner's counsellor changed on the Learners side: their leads that were with the old counsellor go to the new one
 * (with the usual "Counsellor changed" entry). Leads with anyone else stay where they are. The caller has locked the learner.
 */
export async function moveLeadsWithLearner(tx: Tx, learnerId: number, from: number | null, to: number | null, actorId: number) {
  if (from === to) return;
  const rows = await tx
    .select({ id: leads.id, stageId: leads.stageId, ownerId: leads.ownerId, courseFee: leads.courseFee, finalFee: leads.finalFee })
    .from(leads)
    .where(and(eq(leads.learnerId, learnerId), sql`${leads.ownerId} is not distinct from ${from}::int`))
    .orderBy(leads.id)
    .for("update");
  const names = await ownerNames(tx, [from, to]);
  for (const r of rows) await changeLead(tx, r, { set: { ownerId: to }, actorId, names });
}

/** Adds a lead and its first history entries; returns its id. */
export async function insertLead(tx: Tx, values: NewLead, by: { actorId: number; title: "Lead created" | "Lead imported" }): Promise<number> {
  await lockLearnersThenLeads(tx, [values.learnerId]); // before the insert, which would otherwise take a weaker lock on the learner first
  const [row] = await tx.insert(leads).values(values).returning({ id: leads.id });
  // A new lead with nobody picked must not wipe the learner's counsellor; a chosen one always becomes theirs.
  if (values.ownerId != null) await learnerFollows(tx, values.learnerId, values.ownerId);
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
  change: { set?: Partial<NewLead>; moveTo?: StageRow | null; reason?: string | null; actorId: number; note?: string; names?: Map<number | null, string> },
): Promise<boolean> {
  const moved = change.moveTo && change.moveTo.id !== before.stageId ? change.moveTo : null;
  const set: Partial<NewLead> = { ...change.set, ...(moved ? stageChange(moved, change.reason ?? null) : {}) };
  if (Object.keys(set).length === 0) return false;
  const [updated] = await tx.update(leads).set({ ...set, updatedAt: new Date() }).where(eq(leads.id, before.id)).returning({ learnerId: leads.learnerId });
  if (!updated) throw new Error(`Lead ${before.id} no longer exists`);
  const { learnerId } = updated;

  const log = (title: string, comment: string) => logSystemActivity(before.id, change.actorId, title, comment + (change.note ?? ""), tx);
  if (moved) {
    const [from] = await tx.select({ name: pipelineStages.name }).from(pipelineStages).where(eq(pipelineStages.id, before.stageId)).limit(1);
    await log("Status changed", stageChangeNote(from?.name ?? "?", moved, change.reason ?? null));
  }
  const fee = (final: string | null | undefined, course: string | null | undefined) => Number(final ?? course ?? 0);
  const was = fee(before.finalFee, before.courseFee);
  const now = fee(set.finalFee === undefined ? before.finalFee : set.finalFee, set.courseFee === undefined ? before.courseFee : set.courseFee);
  if (was !== now) await log("Fee changed", `Final fee ${was} → ${now}`);
  if (set.ownerId !== undefined && set.ownerId !== before.ownerId) {
    const name = async (id: number | null) => change.names?.get(id) ?? userName(tx, id);
    await log("Counsellor changed", `${await name(before.ownerId)} → ${await name(set.ownerId)}`);
    await learnerFollows(tx, learnerId, set.ownerId);
  }
  return true;
}
