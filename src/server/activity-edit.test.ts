import { beforeAll, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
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
let updateActivityAction: typeof import("@/app/(app)/leads/actions").updateActivityAction;
let asha: Session, ravi: Session, noRight: Session, leadId: number, otherLeadId: number, call: number, note: number;
let followUp: number, noteKind: number, system: number, otherLeadActivity: number;

beforeAll(async () => {
  ({ updateActivityAction } = await import("@/app/(app)/leads/actions"));
  const [role] = await db.insert(s.roles).values({ name: "Counsellor", viewScope: "own", level: 3 }).returning();
  const [a, b, c] = await db.insert(s.users).values([
    { name: "Asha", email: "asha@x.test", roleId: role!.id }, { name: "Ravi", email: "ravi@x.test", roleId: role!.id }, { name: "No", email: "no@x.test", roleId: role!.id },
  ]).returning();
  [asha, ravi, noRight] = [as(a!.id, "own"), as(b!.id, "own"), as(c!.id, "own", false)];
  // A lost lead: editing follow-ups is not tied to the stage.
  const [stage] = await db.insert(s.pipelineStages).values({ name: "Lost", kind: "lost", sortOrder: 9 }).returning();
  const mk = async (owner: Session, phone: string) => {
    const learnerId = await insertLearner(db, { ...placeFor("student", {}), name: phone, phones: [phone], emails: [], city: null, ownerId: owner.user.id });
    const [l] = await db.insert(s.leads).values({ learnerId, stageId: stage!.id, title: "t", ownerId: owner.user.id }).returning();
    return { id: l!.id, learnerId };
  };
  const one = await mk(asha, "9800000001"), two = await mk(ravi, "9800000002");
  [leadId, otherLeadId] = [one.id, two.id];
  const [fu, nt] = await db.insert(s.activityTypes).values([{ name: "Call", hasDate: true }, { name: "Note", hasDate: false }]).returning();
  [followUp, noteKind] = [fu!.id, nt!.id];
  const base = { type: "user" as const, userId: asha.user.id };
  const [x, y, z, w] = await db.insert(s.activities).values([
    { ...base, leadId, learnerId: one.learnerId, typeId: followUp, title: "Call about fee", comment: "old", startsAt: new Date("2030-01-10T00:00:00+05:30"), done: true },
    { ...base, leadId, learnerId: one.learnerId, typeId: noteKind, title: "Note", comment: "old note", done: true },
    { type: "system", leadId, learnerId: one.learnerId, title: "Stage changed" },
    { ...base, leadId: otherLeadId, learnerId: two.learnerId, typeId: followUp, title: "Theirs", startsAt: new Date("2030-02-01T00:00:00+05:30") },
  ]).returning();
  [call, note, system, otherLeadActivity] = [x!.id, y!.id, z!.id, w!.id];
});

const row = async (id: number) => (await db.select().from(s.activities).where(eq(s.activities.id, id)))[0]!;
const edit = (who: Session, lead: number, id: number, o: Record<string, string>) => { current = who; return updateActivityAction(lead, id, {}, form(o)); };
const good = () => ({ type_id: String(followUp), starts_at: "2030-03-05", title: "New title", comment: "new" });

describe("updateActivityAction", () => {
  it("needs the activities.manage right", async () => {
    expect((await edit(noRight, leadId, call, good())).error).toMatch(/permission/);
    expect((await row(call)).title).toBe("Call about fee");
  });
  it("refuses a lead outside the person's scope", async () => {
    expect((await edit(ravi, leadId, call, good())).error).toMatch(/no longer exists/);
    expect((await row(call)).title).toBe("Call about fee");
  });
  it("refuses an activity of another lead, and a system entry", async () => {
    expect((await edit(asha, leadId, otherLeadActivity, good())).error).toMatch(/can't be edited/);
    expect((await edit(asha, leadId, system, good())).error).toMatch(/can't be edited/);
    expect((await row(otherLeadActivity)).title).toBe("Theirs");
    expect((await row(system)).title).toBe("Stage changed");
  });
  it("rejects a missing or invalid date and a non-dated kind", async () => {
    expect((await edit(asha, leadId, call, { ...good(), starts_at: "" })).fieldErrors?.starts_at).toBeTruthy();
    expect((await edit(asha, leadId, call, { ...good(), starts_at: "31-02-2030" })).fieldErrors?.starts_at).toBeTruthy();
    expect((await edit(asha, leadId, call, { ...good(), type_id: String(noteKind) })).fieldErrors?.type_id).toBeTruthy();
    expect((await edit(asha, leadId, call, { ...good(), title: "x".repeat(5000) })).error).toBeTruthy();
    expect((await row(call)).title).toBe("Call about fee");
  });
  it("saves a follow-up on a lost lead (IST midnight), keeping it done", async () => {
    expect(await edit(asha, leadId, call, good())).toEqual({});
    const r = await row(call);
    expect(r).toMatchObject({ title: "New title", comment: "new", done: true, typeId: followUp });
    expect(r.startsAt!.toISOString()).toBe("2030-03-04T18:30:00.000Z");
  });
  it("edits a note's text only", async () => {
    expect((await edit(asha, leadId, note, { type_id: String(noteKind), comment: "  " })).fieldErrors?.comment).toBeTruthy();
    expect(await edit(asha, leadId, note, { type_id: String(followUp), title: "ignored", comment: "better" })).toEqual({});
    expect(await row(note)).toMatchObject({ title: "Note", comment: "better", typeId: noteKind, startsAt: null, done: true });
  });
});
