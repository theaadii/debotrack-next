import "server-only";
import { asc, eq } from "drizzle-orm";
import { db } from "@/db";
import { batches, programs } from "@/db/schema";
import type { Options } from "./options";

const byName = () => db.select().from(programs).orderBy(asc(programs.name));

export async function listProgramsAndBatches() {
  const [progs, bats] = await Promise.all([byName(), db.select().from(batches).orderBy(asc(batches.startDate), asc(batches.name))]);
  return { programs: progs, batches: bats };
}

/** Every program, closed ones too (for the batch forms). */
export const programNames = () => db.select({ id: programs.id, name: programs.name }).from(programs).orderBy(asc(programs.name));

export async function getProgram(id: number) {
  const [row] = await db.select().from(programs).where(eq(programs.id, id)).limit(1);
  return row ?? null;
}

export async function getBatch(id: number) {
  const [row] = await db.select().from(batches).where(eq(batches.id, id)).limit(1);
  return row ?? null;
}

/**
 * The lead form lists only active programs and batches. A lead's own ones stay choosable after they close, otherwise
 * the box would fall back to "None" and saving would silently drop the batch and its fee.
 */
export async function withClosedChoice(offered: Options["programs"], programId: number | null, batchId: number | null): Promise<Options["programs"]> {
  const list = offered.map((p) => ({ ...p, batches: [...p.batches] }));
  if (programId && !list.some((p) => p.id === programId)) {
    const p = await getProgram(programId);
    if (p) list.push({ id: programId, name: `${p.name} (closed)`, batches: [] });
  }
  const own = list.find((p) => p.id === programId);
  if (batchId && own && !own.batches.some((b) => b.id === batchId)) {
    const b = await getBatch(batchId);
    if (b) own.batches.push({ id: b.id, name: `${b.name} (closed)`, fee: Number(b.fee), startDate: b.startDate });
  }
  return list;
}
