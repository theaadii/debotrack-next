import { beforeAll, describe, expect, it, vi } from "vitest";
import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import * as s from "@/db/schema";
import type { Session } from "@/lib/auth";
import { placeFor, insertLearner } from "./learner-service";

vi.mock("@/db", async () => ({ db: await (await import("@/test/pg")).testDb() }));
let current: Session;
vi.mock("@/lib/auth", () => ({ requireSession: async () => current }));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("next/navigation", () => ({ redirect: (url: string) => { throw Object.assign(new Error("redirect"), { url }); } }));

const as = (id: number, viewScope: "all" | "own", can = true) => ({ user: { id, viewScope, level: 3 }, can: () => can }) as unknown as Session;
const form = (o: Record<string, string>) => { const f = new FormData(); for (const [k, v] of Object.entries(o)) f.set(k, v); return f; };
let rescheduleActivityAction: typeof import("@/app/(app)/leads/actions").rescheduleActivityAction;
let listActivities: typeof import("./activities").listActivities;
let asha: Session, ravi: Session, noRight: Session, leadId: number, otherLeadId: number;
let open: number, done: number, note: number, system: number, theirs: number;

vi.mock("server-only", () => ({}));

beforeAll(async () => {
  ({ rescheduleActivityAction } = await import("@/app/(app)/leads/actions"));
  ({ listActivities } = await import("./activities"));
  const [role] = await db.insert(s.roles).values({ name: "Counsellor", viewScope: "own", level: 3 }).returning();
  const [a, b, c] = await db.insert(s.users).values([
    { name: "Asha", email: "asha@x.test", roleId: role!.id }, { name: "Ravi", email: "ravi@x.test", roleId: role!.id }, { name: "No", email: "no@x.test", roleId: role!.id },
  ]).returning();
  [asha, ravi, noRight] = [as(a!.id, "own"), as(b!.id, "own"), as(c!.id, "own", false)];
  // A lost lead: rescheduling is not tied to the stage.
  const [stage] = await db.insert(s.pipelineStages).values({ name: "Lost", kind: "lost", sortOrder: 9 }).returning();
  const mk = async (owner: Session, phone: string) => {
    const learnerId = await insertLearner(db, { ...placeFor("student", {}), name: phone, phones: [phone], emails: [], city: null, ownerId: owner.user.id });
    const [l] = await db.insert(s.leads).values({ learnerId, stageId: stage!.id, title: "t", ownerId: owner.user.id }).returning();
    return { id: l!.id, learnerId };
  };
  const one = await mk(asha, "9800000011"), two = await mk(ravi, "9800000012");
  [leadId, otherLeadId] = [one.id, two.id];
  const [fu, nt] = await db.insert(s.activityTypes).values([{ name: "Call", hasDate: true }, { name: "Note", hasDate: false }]).returning();
  const base = { type: "user" as const, userId: asha.user.id };
  const [w, x, y, z, v] = await db.insert(s.activities).values([
    { ...base, leadId, learnerId: one.learnerId, typeId: fu!.id, title: "Call about fee", startsAt: new Date("2030-01-10T00:00:00+05:30") },
    { ...base, leadId, learnerId: one.learnerId, typeId: fu!.id, title: "Finished", startsAt: new Date("2030-01-11T00:00:00+05:30"), done: true },
    { ...base, leadId, learnerId: one.learnerId, typeId: nt!.id, title: "Note", comment: "n", done: true },
    { type: "system", leadId, learnerId: one.learnerId, title: "Stage changed", done: true },
    { ...base, leadId: otherLeadId, learnerId: two.learnerId, typeId: fu!.id, title: "Theirs", startsAt: new Date("2030-02-01T00:00:00+05:30") },
  ]).returning();
  [open, done, note, system, theirs] = [w!.id, x!.id, y!.id, z!.id, v!.id];
});

const row = async (id: number) => (await db.select().from(s.activities).where(eq(s.activities.id, id)))[0]!;
const resched = (who: Session, lead: number, id: number, o: Record<string, string>) => { current = who; return rescheduleActivityAction(lead, id, {}, form(o)); };
const log = () => db.select().from(s.activities).where(and(eq(s.activities.leadId, leadId), eq(s.activities.title, "Follow-up rescheduled")));
const untouched = async () => expect((await row(open)).startsAt!.toISOString()).toBe("2030-01-09T18:30:00.000Z");

describe("rescheduleActivityAction", () => {
  it("needs the activities.manage right", async () => {
    expect((await resched(noRight, leadId, open, { starts_at: "2030-03-05" })).error).toMatch(/permission/);
    await untouched();
  });
  it("refuses a lead outside the person's scope", async () => {
    expect((await resched(ravi, leadId, open, { starts_at: "2030-03-05" })).error).toMatch(/no longer exists/);
    await untouched();
  });
  it("refuses another lead's activity, a system entry, a done follow-up and a note", async () => {
    for (const id of [theirs, system, done, note]) expect((await resched(asha, leadId, id, { starts_at: "2030-03-05" })).error).toMatch(/can't be rescheduled/);
    expect((await row(theirs)).startsAt!.toISOString()).toBe("2030-01-31T18:30:00.000Z");
    expect((await row(done)).startsAt!.toISOString()).toBe("2030-01-10T18:30:00.000Z");
    expect(await log()).toHaveLength(0);
  });
  it("rejects the same day, a missing or invalid date and a too-long reason", async () => {
    expect((await resched(asha, leadId, open, { starts_at: "2030-01-10" })).fieldErrors?.starts_at).toBe("Pick a different date.");
    expect((await resched(asha, leadId, open, { starts_at: "" })).fieldErrors?.starts_at).toBeTruthy();
    expect((await resched(asha, leadId, open, { starts_at: "31-02-2030" })).fieldErrors?.starts_at).toBeTruthy();
    expect((await resched(asha, leadId, open, { starts_at: "2030-03-05", reason: "x".repeat(201) })).fieldErrors?.reason).toBeTruthy();
    await untouched();
    expect(await log()).toHaveLength(0);
  });
  it("moves the SAME row on a lost lead (IST midnight), adds no activity, logs old -> new with the reason", async () => {
    const before = await db.select().from(s.activities).where(eq(s.activities.leadId, leadId));
    expect(await resched(asha, leadId, open, { starts_at: "05-03-2030", reason: "Asked to call later" })).toEqual({});
    const after = await db.select().from(s.activities).where(eq(s.activities.leadId, leadId));
    const moved = await row(open);
    expect(moved).toMatchObject({ id: open, title: "Call about fee", done: false });
    expect(moved.startsAt!.toISOString()).toBe("2030-03-04T18:30:00.000Z");
    // Only the system entry is new; no second follow-up.
    expect(after.length).toBe(before.length + 1);
    expect(after.filter((r) => r.type === "user").length).toBe(before.filter((r) => r.type === "user").length);
    const [entry] = await log();
    expect(entry).toMatchObject({ type: "system", done: true, startsAt: null, userId: asha.user.id, comment: "Call · 10-01-2030 → 05-03-2030\nReason: Asked to call later" });
  });
  it("the Activities page lists that follow-up once, with the new date", async () => {
    current = asha;
    const { rows, total } = await listActivities(asha, "all", 1, 50);
    const mine = rows.filter((r) => r.leadId === leadId && r.title === "Call about fee");
    expect(mine).toHaveLength(1);
    expect(mine[0]!.startsAt!.toISOString()).toBe("2030-03-04T18:30:00.000Z");
    expect(rows.some((r) => r.title === "Follow-up rescheduled")).toBe(false);
    expect(total).toBe(rows.length);
  });
});
