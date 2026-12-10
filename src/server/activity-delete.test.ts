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

const as = (id: number, can: (k: string) => boolean) => ({ user: { id, viewScope: "all", level: 3 }, can }) as unknown as Session;
const form = (o: Record<string, string>) => { const f = new FormData(); for (const [k, v] of Object.entries(o)) f.set(k, v); return f; };
let actions: typeof import("@/app/(app)/leads/actions");
let boss: Session, plain: Session, leadId: number, followUp: number, noteKind: number, call: number, note: number, system: number;

beforeAll(async () => {
  actions = await import("@/app/(app)/leads/actions");
  const [role] = await db.insert(s.roles).values({ name: "Counsellor", level: 3 }).returning();
  const [a, b] = await db.insert(s.users).values([{ name: "Boss", email: "boss@x.test", roleId: role!.id }, { name: "Plain", email: "plain@x.test", roleId: role!.id }]).returning();
  boss = as(a!.id, () => true);
  plain = as(b!.id, (k) => k !== "activities.delete");
  const [stage] = await db.insert(s.pipelineStages).values({ name: "New", kind: "open", sortOrder: 1 }).returning();
  const learnerId = await insertLearner(db, { ...placeFor("student", {}), name: "L", phones: ["9800000009"], emails: [], city: null, ownerId: a!.id });
  const [lead] = await db.insert(s.leads).values({ learnerId, stageId: stage!.id, title: "t", ownerId: a!.id }).returning();
  leadId = lead!.id;
  const [fu, nt] = await db.insert(s.activityTypes).values([{ name: "Call", hasDate: true }, { name: "Note", hasDate: false }]).returning();
  [followUp, noteKind] = [fu!.id, nt!.id];
  const base = { type: "user" as const, userId: a!.id, leadId, learnerId };
  const [x, y, z] = await db.insert(s.activities).values([
    { ...base, typeId: followUp, title: "Call back", startsAt: new Date("2030-01-10T00:00:00+05:30") },
    { ...base, typeId: noteKind, title: "Note", comment: "keep me" },
    { type: "system", leadId, learnerId, title: "Stage changed" },
  ]).returning();
  [call, note, system] = [x!.id, y!.id, z!.id];
});

const exists = async (id: number) => (await db.select().from(s.activities).where(eq(s.activities.id, id))).length === 1;

describe("deleteActivityFormAction", () => {
  it("is refused without the activities.delete right", async () => {
    current = plain;
    await expect(actions.deleteActivityFormAction(note, leadId)).rejects.toMatchObject({ url: "/forbidden" });
    expect(await exists(note)).toBe(true);
  });
  it("never deletes a system entry", async () => {
    current = boss;
    await actions.deleteActivityFormAction(system, leadId);
    expect(await exists(system)).toBe(true);
  });
  it("deletes a note and a follow-up, and says so in the lead's log", async () => {
    current = boss;
    await actions.deleteActivityFormAction(note, leadId);
    await actions.deleteActivityFormAction(call, leadId);
    expect(await exists(note)).toBe(false);
    expect(await exists(call)).toBe(false);
    const log = await db.select({ title: s.activities.title }).from(s.activities).where(and(eq(s.activities.leadId, leadId), eq(s.activities.type, "system")));
    expect(log.map((l) => l.title)).toEqual(expect.arrayContaining(["Note deleted", "Follow-up deleted"]));
  });
});

describe("the follow-up title is one of the Settings list", () => {
  const plan = async (title: string) => { current = boss; await db.update(s.activities).set({ done: true }); return actions.addActivityAction(leadId, {}, form({ type_id: String(followUp), starts_at: "2030-05-01", title, comment: "why" })); };
  it("takes any text while the list is empty (the type's name when blank)", async () => {
    expect(await plan("")).toEqual({});
    expect((await db.select().from(s.activities).where(eq(s.activities.title, "Call"))).length).toBe(1);
  });
  it("must be on the list once there is one", async () => {
    await db.insert(s.followUpTitles).values([{ name: "Fee discussion", sortOrder: 1 }]);
    expect((await plan("")).fieldErrors?.title).toBeTruthy();
    expect((await plan("Something else")).fieldErrors?.title).toBeTruthy();
    expect(await plan("Fee discussion")).toEqual({});
  });
});

describe("notes and tasks", () => {
  const add = (o: Record<string, string>) => { current = boss; return actions.addActivityAction(leadId, {}, form(o)); };
  const task = () => ({ type_id: String(followUp), starts_at: "2030-06-01", title: "Fee discussion", comment: "why" });
  const aNote = (title: string, comment = "text") => ({ type_id: String(noteKind), title, comment });

  it("a note needs a title ticked for notes and a description; a task needs a description too", async () => {
    await db.update(s.activities).set({ done: true });
    await db.update(s.followUpTitles).set({ forNote: false });
    await db.insert(s.followUpTitles).values({ name: "General note", sortOrder: 2, forTask: false });
    expect((await add(aNote("Fee discussion"))).fieldErrors?.title).toBeTruthy();
    expect((await add({ ...task(), title: "General note" })).fieldErrors?.title).toBeTruthy();
    expect((await add(aNote("General note", " "))).fieldErrors?.comment).toBeTruthy();
    expect((await add({ ...task(), comment: " " })).fieldErrors?.comment).toBeTruthy();
    expect(await add(aNote("General note"))).toEqual({});
  });
  it("one open task at a time: no second one and no reopening beside it, while notes are still taken", async () => {
    await db.update(s.activities).set({ done: true });
    expect(await add(task())).toEqual({});
    expect((await add(task())).error).toMatch(/open task/);
    expect(await add(aNote("General note"))).toEqual({});
    const [done] = await db.select().from(s.activities).where(and(eq(s.activities.leadId, leadId), eq(s.activities.title, "Call")));
    expect(await actions.toggleActivityAction(done!.id, leadId, false)).toMatchObject({ ok: false, error: expect.stringMatching(/open task/) });
  });
});
