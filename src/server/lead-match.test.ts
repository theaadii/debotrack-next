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

const as = (id: number, viewScope: "all" | "own") => ({ user: { id, viewScope }, can: () => true }) as unknown as Session;
let admin: Session, asha: Session, ravi: Session;
let createLeadAction: typeof import("@/app/(app)/leads/actions").createLeadAction, updateLeadAction: typeof import("@/app/(app)/leads/actions").updateLeadAction;
let createLearnerAction: typeof import("@/app/(app)/learners/actions").createLearnerAction;

beforeAll(async () => {
  ({ createLeadAction, updateLeadAction } = await import("@/app/(app)/leads/actions"));
  ({ createLearnerAction } = await import("@/app/(app)/learners/actions"));
  const [full, own] = await db.insert(s.roles).values([{ name: "Admin", permissionType: "all" }, { name: "Counsellor", viewScope: "own" }]).returning();
  const [a, b, c] = await db.insert(s.users).values([
    { name: "Admin", email: "admin@x.test", roleId: full!.id },
    { name: "Asha", email: "asha@x.test", roleId: own!.id },
    { name: "Ravi", email: "ravi@x.test", roleId: own!.id },
  ]).returning();
  [admin, asha, ravi] = [as(a!.id, "all"), as(b!.id, "own"), as(c!.id, "own")];
  await db.insert(s.pipelineStages).values({ name: "New", kind: "open", sortOrder: 1 });
});

const form = (o: Record<string, string>) => { const f = new FormData(); for (const [k, v] of Object.entries({ kind: "student", ...o })) f.set(k, v); return f; };
const learnerCount = async () => (await db.select().from(s.learners)).length;
/** Runs the action as `who`; returns the form state, or "saved" when it went through to the redirect. */
async function submit(who: Session, o: Record<string, string>) {
  current = who;
  try { return await createLeadAction(null as never, form(o)); } catch (e) { if ((e as { url?: string }).url) return "saved"; throw e; }
}
const mk = (name: string, phones: string[], emails: string[], ownerId: number) => insertLearner(db, { ...placeFor("student", {}), name, phones, emails, city: null, ownerId });

describe("lead create: existing phone / email", () => {
  let ashaLearner: number, ravisLearner: number;
  beforeAll(async () => {
    ashaLearner = await mk("Meera", ["+91 98765 43210", "090000 11111"], ["meera@x.test"], asha.user.id);
    ravisLearner = await mk("Kiran", ["9123456780"], [], ravi.user.id);
  });

  const asks = async (who: Session, o: Record<string, string>) => {
    const before = await learnerCount();
    const r = await submit(who, { name: "New Person", ...o });
    expect(r, JSON.stringify(r)).not.toBe("saved");
    expect(await learnerCount()).toBe(before);
    return r as Exclude<typeof r, string>;
  };

  it("same phone typed exactly", async () => { expect((await asks(asha, { phone: "+91 98765 43210" })).duplicate?.matches[0]?.id).toBe(ashaLearner); });
  it("bare 10 digits", async () => { await asks(asha, { phone: "9876543210" }); });
  it("with spaces / dashes", async () => { await asks(asha, { phone: "98765-43210" }); });
  it("with +91 prefix and no spaces", async () => { await asks(asha, { phone: "+919876543210" }); });
  it("leading 0", async () => { await asks(asha, { phone: "09876543210" }); });
  it("secondary number", async () => { await asks(asha, { phone: "9000011111" }); });
  it("email only", async () => { await asks(asha, { email: "MEERA@x.test " }); });
  it("admin sees it too", async () => { await asks(admin, { phone: "9876543210" }); });
  it("typed among several numbers", async () => { await asks(asha, { phone: "9555555555, 9876543210" }); });
  it("out-of-scope learner is still detected, without leaking details", async () => {
    const r = await asks(asha, { phone: "9123456780" });
    const m = r.duplicate!.matches[0]!;
    expect(m).toMatchObject({ id: ravisLearner, open: false });
    expect(JSON.stringify(r.duplicate)).not.toContain("9123456780");
    expect(r.duplicate!.merge).toBeUndefined();
  });
  it("picked-learner path: a number someone else has", async () => {
    await asks(asha, { learner_id: String(ashaLearner), phone: "9123456780" });
  });
  it("no match: saves", async () => { expect(await submit(asha, { name: "Fresh", phone: "9333333333" })).toBe("saved"); });
  it("keep separate goes through", async () => {
    const r = await asks(asha, { phone: "9876543210" });
    expect(await submit(asha, { name: "New Person", phone: "9876543210", match_choice: "separate", match_seen: r.duplicate!.seen })).toBe("saved");
    expect((await db.select().from(s.learners).where(eq(s.learners.name, "New Person"))).length).toBe(1);
  });
});

describe("lead edit and learner create: existing phone", () => {
  it("editing a lead to a number another learner has asks first", async () => {
    const a = await mk("Edit Me", ["9444444444"], [], asha.user.id);
    await mk("Other", ["9777777777"], [], asha.user.id);
    const [stage] = await db.select().from(s.pipelineStages);
    const [lead] = await db.insert(s.leads).values({ learnerId: a, stageId: stage!.id, title: "t", ownerId: asha.user.id }).returning();
    current = asha;
    const r = await updateLeadAction(lead!.id, null as never, form({ name: "Edit Me", phone: "9444444444, 097777 77777" }));
    expect(r.duplicate?.matches.map((m) => m.name)).toEqual(["Other"]);
    expect((await db.select().from(s.learners).where(eq(s.learners.id, a)))[0]!.phones).toEqual(["9444444444"]);
  });

  it("creating a learner with a number another counsellor has asks first, naming no details", async () => {
    current = asha;
    const r = await createLearnerAction(null as never, form({ name: "Dup", phone: "+91 91234 56780" }));
    expect(r.duplicate?.matches).toEqual([expect.objectContaining({ name: "Kiran", open: false, details: ["Looked after by another counsellor."] })]);
  });
});
