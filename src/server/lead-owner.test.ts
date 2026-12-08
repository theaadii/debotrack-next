import { beforeAll, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import * as s from "@/db/schema";
import type { Session } from "@/lib/auth";
import { placeFor, insertLearner } from "./learner-service";
import { getLearner, listLearners } from "./learners";

vi.mock("@/db", async () => ({ db: await (await import("@/test/pg")).testDb() }));
let current: Session;
vi.mock("@/lib/auth", () => ({ requireSession: async () => current }));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("next/navigation", () => ({ redirect: (url: string) => { throw Object.assign(new Error("redirect"), { url }); } }));

const as = (id: number, viewScope: "all" | "own") => ({ user: { id, viewScope }, can: () => true }) as unknown as Session;
let admin: Session, asha: Session, ravi: Session, meena: Session;
let updateLeadAction: typeof import("@/app/(app)/leads/actions").updateLeadAction, bulkEditLeadsAction: typeof import("@/app/(app)/leads/actions").bulkEditLeadsAction;
let stageId: number, n = 0;

beforeAll(async () => {
  ({ updateLeadAction, bulkEditLeadsAction } = await import("@/app/(app)/leads/actions"));
  const [full, own] = await db.insert(s.roles).values([{ name: "Admin", permissionType: "all" }, { name: "Counsellor", viewScope: "own" }]).returning();
  const [a, b, c, d] = await db.insert(s.users).values([
    { name: "Admin", email: "admin@x.test", roleId: full!.id },
    { name: "Asha", email: "asha@x.test", roleId: own!.id },
    { name: "Ravi", email: "ravi@x.test", roleId: own!.id },
    { name: "Meena", email: "meena@x.test", roleId: own!.id },
  ]).returning();
  [admin, asha, ravi, meena] = [as(a!.id, "all"), as(b!.id, "own"), as(c!.id, "own"), as(d!.id, "own")];
  const [stage] = await db.insert(s.pipelineStages).values({ name: "New", kind: "open", sortOrder: 1 }).returning();
  stageId = stage!.id;
});

/** A learner and one lead each, both looked after by `owner`; a second lead for the same learner is added by `addLead`. */
async function learnerWithLead(owner: Session, learnerOwner: Session = owner) {
  const phone = `98000${String(++n).padStart(5, "0")}`;
  const learnerId = await insertLearner(db, { ...placeFor("student", {}), name: `Learner ${n}`, phones: [phone], emails: [], city: null, ownerId: learnerOwner.user.id });
  return { learnerId, phone, leadId: await addLead(learnerId, owner) };
}
async function addLead(learnerId: number, owner: Session) {
  const [lead] = await db.insert(s.leads).values({ learnerId, stageId, title: "t", ownerId: owner.user.id }).returning();
  return lead!.id;
}
const counsellorOf = async (learnerId: number) => (await getLearner(admin, learnerId))!.ownerId;
const form = (o: Record<string, string>) => { const f = new FormData(); for (const [k, v] of Object.entries({ kind: "student", ...o })) f.set(k, v); return f; };
/** The lead form as the edit page sends it, with the counsellor picked. */
async function editOwner(leadId: number, phone: string, learnerId: number, to: Session) {
  current = admin;
  const [l] = await db.select().from(s.learners).where(eq(s.learners.id, learnerId));
  try { return await updateLeadAction(leadId, null as never, form({ name: l!.name, phone, owner_id: String(to.user.id) })); } catch (e) { if ((e as { url?: string }).url) return "saved"; throw e; }
}
const bulkOwner = (ids: number[], to: Session) => { current = admin; return bulkEditLeadsAction(ids, { owner_id: String(to.user.id) }); };

describe("changing a lead's counsellor moves the learner's counsellor with it", () => {
  it("lead edit form", async () => {
    const { learnerId, phone, leadId } = await learnerWithLead(asha);
    expect(await editOwner(leadId, phone, learnerId, ravi)).toBe("saved");
    expect((await db.select().from(s.leads).where(eq(s.leads.id, leadId)))[0]!.ownerId).toBe(ravi.user.id);
    expect(await counsellorOf(learnerId)).toBe(ravi.user.id);
  });

  it("bulk edit (also what the inline counsellor change on the list uses)", async () => {
    const one = await learnerWithLead(asha), two = await learnerWithLead(asha);
    expect(await bulkOwner([one.leadId, two.leadId], ravi)).toMatchObject({ ok: true, count: 2 });
    expect(await counsellorOf(one.learnerId)).toBe(ravi.user.id);
    expect(await counsellorOf(two.learnerId)).toBe(ravi.user.id);
  });

  it("the Learners list and profile show the new counsellor, and 'own' scope follows it", async () => {
    const { learnerId, leadId } = await learnerWithLead(asha);
    await bulkOwner([leadId], ravi);
    expect((await getLearner(admin, learnerId))!.owner).toBe("Ravi");
    const listed = (await listLearners(admin, {}, 1, 500)).rows.find((r) => r.id === learnerId);
    expect(listed?.owner).toBe("Ravi");
    expect(await getLearner(ravi, learnerId)).not.toBeNull();
    expect(await getLearner(asha, learnerId)).toBeNull();
  });

  it("an unassigned lead on an unassigned learner follows too", async () => {
    const { learnerId, leadId } = await learnerWithLead(asha);
    await db.update(s.leads).set({ ownerId: null }).where(eq(s.leads.id, leadId));
    await db.update(s.learners).set({ ownerId: null }).where(eq(s.learners.id, learnerId));
    await bulkOwner([leadId], ravi);
    expect(await counsellorOf(learnerId)).toBe(ravi.user.id);
  });
});

describe("lead counts on the Learners list are scoped to what the person may see", () => {
  it("'own' scope counts only their own leads; no leads.view counts none; the learner stays listed", async () => {
    const { learnerId } = await learnerWithLead(asha);
    await addLead(learnerId, ravi);
    const countsFor = async (who: Session) => (await listLearners(who, {}, 1, 500)).rows.find((r) => r.id === learnerId);
    expect(await countsFor(admin)).toMatchObject({ enquiries: 2, openEnquiries: 2 });
    expect(await countsFor(asha)).toMatchObject({ enquiries: 1, openEnquiries: 1, enrolled: 0, lostEnquiries: 0 });
    const noLeads = { user: asha.user, can: (p: string) => p !== "leads.view" } as unknown as Session;
    expect(await countsFor(noLeads)).toMatchObject({ enquiries: 0, openEnquiries: 0, enrolled: 0, lostEnquiries: 0 });
    // The lead filters can't reveal what the counts hide.
    expect((await listLearners(noLeads, { enrolment: "enrolled" }, 1, 500)).rows.find((r) => r.id === learnerId)).toBeUndefined();
    expect((await listLearners(noLeads, { stageId }, 1, 500)).rows.find((r) => r.id === learnerId)).toBeUndefined();
  });
});

describe("when the learner's counsellor stays put", () => {
  it("a learner someone else was deliberately given is left alone", async () => {
    const { learnerId, leadId } = await learnerWithLead(asha, meena);
    await bulkOwner([leadId], ravi);
    expect(await counsellorOf(learnerId)).toBe(meena.user.id);
  });

  it("with several leads, the learner moves only when the old counsellor's last lead has gone", async () => {
    const { learnerId, leadId } = await learnerWithLead(asha);
    const second = await addLead(learnerId, asha);
    await bulkOwner([leadId], ravi);
    expect(await counsellorOf(learnerId)).toBe(asha.user.id);
    await bulkOwner([second], ravi);
    expect(await counsellorOf(learnerId)).toBe(ravi.user.id);
  });

  it("another counsellor's lead moving does not take the learner", async () => {
    const { learnerId, leadId } = await learnerWithLead(asha);
    const other = await addLead(learnerId, ravi);
    await bulkOwner([other], meena);
    expect(await counsellorOf(learnerId)).toBe(asha.user.id);
    expect((await db.select().from(s.leads).where(eq(s.leads.id, leadId)))[0]!.ownerId).toBe(asha.user.id);
  });
});
