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

const as = (id: number, viewScope: "all" | "own", level = 3) => ({ user: { id, viewScope, level }, can: () => true }) as unknown as Session;
let admin: Session, asha: Session, ravi: Session, meena: Session, boss: Session, lead2: Session, custom: Session, gone: Session;
let updateLeadAction: typeof import("@/app/(app)/leads/actions").updateLeadAction, bulkEditLeadsAction: typeof import("@/app/(app)/leads/actions").bulkEditLeadsAction, createLeadAction: typeof import("@/app/(app)/leads/actions").createLeadAction;
let updateLearnerAction: typeof import("@/app/(app)/learners/actions").updateLearnerAction, bulkEditLearnersAction: typeof import("@/app/(app)/learners/actions").bulkEditLearnersAction, createLearnerAction: typeof import("@/app/(app)/learners/actions").createLearnerAction;
let stageId: number, n = 0;

beforeAll(async () => {
  ({ updateLeadAction, bulkEditLeadsAction, createLeadAction } = await import("@/app/(app)/leads/actions"));
  ({ updateLearnerAction, bulkEditLearnersAction, createLearnerAction } = await import("@/app/(app)/learners/actions"));
  const [sup, full, own, cust] = await db.insert(s.roles).values([
    { name: "Super Admin", permissionType: "all", level: 1 }, { name: "Admin", permissionType: "all", level: 2 },
    { name: "Counsellor", viewScope: "own", level: 3 }, { name: "Trainer", viewScope: "own", level: 4 },
  ]).returning();
  const [a, b, c, d, e, f, g, h] = await db.insert(s.users).values([
    { name: "Admin", email: "admin@x.test", roleId: full!.id },
    { name: "Asha", email: "asha@x.test", roleId: own!.id },
    { name: "Ravi", email: "ravi@x.test", roleId: own!.id },
    { name: "Meena", email: "meena@x.test", roleId: own!.id },
    { name: "Boss", email: "boss@x.test", roleId: sup!.id },
    { name: "Second Admin", email: "admin2@x.test", roleId: full!.id },
    { name: "Tara", email: "tara@x.test", roleId: cust!.id },
    { name: "Gone", email: "gone@x.test", roleId: own!.id, active: false },
  ]).returning();
  [admin, asha, ravi, meena] = [as(a!.id, "all", 2), as(b!.id, "own"), as(c!.id, "own"), as(d!.id, "own")];
  [boss, lead2, custom, gone] = [as(e!.id, "all", 1), as(f!.id, "all", 2), as(g!.id, "own", 4), as(h!.id, "own")];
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

describe("the Learners list shows the counsellor of the learner's newest lead, even if the stored copy is stale", () => {
  it("column and filter follow the lead, not learners.owner_id", async () => {
    const { learnerId } = await learnerWithLead(asha);
    await addLead(learnerId, ravi); // the newest lead
    await db.update(s.learners).set({ ownerId: asha.user.id }).where(eq(s.learners.id, learnerId)); // stale copy
    const rows = async (f: object) => (await listLearners(admin, f, 1, 500)).rows.filter((r) => r.id === learnerId);
    expect((await rows({}))[0]?.owner).toBe("Ravi");
    expect(await rows({ ownerId: ravi.user.id })).toHaveLength(1);
    expect(await rows({ ownerId: asha.user.id })).toHaveLength(0);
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

describe("the learner's counsellor always follows the lead's (last write wins)", () => {
  it("a learner someone else was given follows too", async () => {
    const { learnerId, leadId } = await learnerWithLead(asha, meena);
    await bulkOwner([leadId], ravi);
    expect(await counsellorOf(learnerId)).toBe(ravi.user.id);
  });

  it("with several leads, the learner takes the latest change", async () => {
    const { learnerId, leadId } = await learnerWithLead(asha);
    const second = await addLead(learnerId, asha);
    await bulkOwner([leadId], ravi);
    expect(await counsellorOf(learnerId)).toBe(ravi.user.id);
    await bulkOwner([second], meena);
    expect(await counsellorOf(learnerId)).toBe(meena.user.id);
  });

  it("a new lead for an existing learner sets the learner's counsellor", async () => {
    const { learnerId, phone } = await learnerWithLead(asha);
    current = admin;
    const f = form({ name: "Learner", phone, learner_id: String(learnerId), match_choice: "separate", owner_id: String(ravi.user.id) });
    await expect(createLeadAction(null as never, f)).rejects.toMatchObject({ url: expect.stringContaining("/leads/") });
    expect(await counsellorOf(learnerId)).toBe(ravi.user.id);
  });
});

describe("a new lead with nobody picked leaves the learner's counsellor alone", () => {
  it("the Super Admin adding a lead for an existing learner and picking nobody", async () => {
    const { learnerId, phone } = await learnerWithLead(asha);
    current = boss;
    const f = form({ name: "Learner", phone, learner_id: String(learnerId), match_choice: "separate", owner_id: "" });
    await expect(createLeadAction(null as never, f)).rejects.toMatchObject({ url: expect.stringContaining("/leads/") });
    const newest = (await db.select().from(s.leads).where(eq(s.leads.learnerId, learnerId)).orderBy(s.leads.id)).slice(-1)[0]!;
    expect(newest.ownerId).toBeNull();
    expect(await counsellorOf(learnerId)).toBe(asha.user.id);
  });

  it("an import row that resolves to unassigned (the Super Admin importing 'me') onto an existing learner", async () => {
    const { importSpreadsheet } = await import("./importer");
    const phone = `94000${String(++n).padStart(5, "0")}`;
    const learnerId = await insertLearner(db, { ...placeFor("student", {}), name: `Imp ${n}`, phones: [phone], emails: [], city: null, ownerId: asha.user.id });
    const r = await importSpreadsheet(boss, [["Learner Name", "Phone"], [`Imp ${n}`, phone]], { learnersOnly: false, defaultSourceId: null, assign: "me", all: {} });
    expect(r.failed).toHaveLength(0);
    expect((await db.select().from(s.leads).where(eq(s.leads.learnerId, learnerId)))[0]!.ownerId).toBeNull();
    expect(await counsellorOf(learnerId)).toBe(asha.user.id);
  });
});

describe("changing the learner's counsellor moves the leads that were with the old one", () => {
  const leadOwner = async (id: number) => (await db.select().from(s.leads).where(eq(s.leads.id, id)))[0]!.ownerId;
  const history = async (id: number) => (await db.select().from(s.activities).where(eq(s.activities.leadId, id))).filter((a) => a.title === "Counsellor changed");

  async function twoLeads() {
    const { learnerId, phone, leadId } = await learnerWithLead(asha);
    return { learnerId, phone, mine: leadId, other: await addLead(learnerId, meena) };
  }

  it("learner edit form: the old counsellor's leads follow, with the usual history entry; others stay", async () => {
    const { learnerId, phone, mine, other } = await twoLeads();
    current = admin;
    await expect(updateLearnerAction(learnerId, null as never, form({ name: "Learner", phone, owner_id: String(ravi.user.id) }))).rejects.toMatchObject({ url: expect.any(String) });
    expect(await counsellorOf(learnerId)).toBe(ravi.user.id);
    expect(await leadOwner(mine)).toBe(ravi.user.id);
    expect(await leadOwner(other)).toBe(meena.user.id);
    expect((await history(mine))[0]!.comment).toBe("Asha → Ravi");
    expect(await history(other)).toHaveLength(0);
  });

  it("learners bulk edit does the same", async () => {
    const one = await twoLeads(), two = await twoLeads();
    current = admin;
    expect(await bulkEditLearnersAction([one.learnerId, two.learnerId], { owner_id: String(ravi.user.id) })).toMatchObject({ ok: true, count: 2 });
    for (const x of [one, two]) {
      expect(await counsellorOf(x.learnerId)).toBe(ravi.user.id);
      expect(await leadOwner(x.mine)).toBe(ravi.user.id);
      expect(await leadOwner(x.other)).toBe(meena.user.id);
    }
  });
});

describe("only an Administrator (2) or Counsellor (3) can be a counsellor: not the Super Admin (1), not a custom role (4+)", () => {
  const leadOwner = async (id: number) => (await db.select().from(s.leads).where(eq(s.leads.id, id)))[0]!.ownerId;
  const run = async (fn: () => Promise<unknown>) => { try { return await fn(); } catch (e) { if ((e as { url?: string }).url) return "saved"; throw e; } };
  const editLead = (leadId: number, learnerId: number, phone: string, owner: Session | "") =>
    run(() => { current = admin; return updateLeadAction(leadId, null as never, form({ name: "L", phone, owner_id: owner ? String(owner.user.id) : "" })); }) as Promise<{ fieldErrors?: Record<string, string> } | "saved">;
  const newLead = (who: Session, o: Record<string, string>) => run(() => { current = who; return createLeadAction(null as never, form({ name: `New ${++n}`, phone: `97000${String(n).padStart(5, "0")}`, ...o })); }) as Promise<{ fieldErrors?: Record<string, string> } | "saved">;

  it("the pickers list only active level 2 and 3 users", async () => {
    const { getOptions } = await import("./options");
    const names = (await getOptions()).counsellors.map((u) => u.name);
    expect(names).toEqual(expect.arrayContaining(["Admin", "Second Admin", "Asha"]));
    for (const out of ["Boss", "Tara", "Gone"]) expect(names).not.toContain(out);
  });

  it("the filters list everyone who owns data, the Super Admin and switched-off sign-ins too", async () => {
    await learnerWithLead(boss);
    await learnerWithLead(gone);
    const { getOptions } = await import("./options");
    const owners = (await getOptions()).owners;
    expect(owners.find((u) => u.id === boss.user.id)).toBeTruthy();
    expect(owners.find((u) => u.id === gone.user.id)?.name).toBe("Gone (disabled)");
  });

  it("the edit forms bar a saved owner of level 1 or 4+, active or not, by their level", async () => {
    const { savedOwner } = await import("./learner-service");
    expect(await savedOwner(boss.user.id, "Boss")).toMatchObject({ ownerBarred: true, ownerValue: "", currentOwner: null });
    expect(await savedOwner(custom.user.id, "Tara")).toMatchObject({ ownerBarred: true, ownerValue: "", currentOwner: null });
    expect(await savedOwner(lead2.user.id, "Second Admin")).toMatchObject({ ownerBarred: false, ownerValue: String(lead2.user.id) });
    expect(await savedOwner(gone.user.id, "Gone")).toMatchObject({ ownerBarred: false, ownerValue: String(gone.user.id), currentOwner: { id: gone.user.id } });
    expect(await savedOwner(null, null)).toMatchObject({ ownerBarred: false, ownerValue: "", currentOwner: null });
  });

  it("lead edit: refused for level 1, level 4 and an inactive user; accepted for Administrator and Counsellor", async () => {
    const { learnerId, phone, leadId } = await learnerWithLead(asha);
    for (const bad of [boss, custom, gone]) expect(await editLead(leadId, learnerId, phone, bad)).toMatchObject({ fieldErrors: { owner_id: expect.any(String) } });
    expect(await leadOwner(leadId)).toBe(asha.user.id);
    for (const ok of [lead2, ravi]) {
      expect(await editLead(leadId, learnerId, phone, ok)).toBe("saved");
      expect(await leadOwner(leadId)).toBe(ok.user.id);
    }
  });

  it("a lead already with the Super Admin can't be saved until someone else is chosen", async () => {
    const { learnerId, phone, leadId } = await learnerWithLead(boss);
    expect(await editLead(leadId, learnerId, phone, "")).toMatchObject({ fieldErrors: { owner_id: expect.any(String) } });
    expect(await leadOwner(leadId)).toBe(boss.user.id);
    expect(await editLead(leadId, learnerId, phone, ravi)).toBe("saved");
    expect(await counsellorOf(learnerId)).toBe(ravi.user.id);
  });

  it("bulk edit of leads and of learners: refused for level 1, 4 and inactive; accepted for an administrator and a counsellor", async () => {
    const { learnerId, leadId } = await learnerWithLead(asha);
    current = admin;
    for (const bad of [boss, custom, gone]) {
      expect(await bulkEditLeadsAction([leadId], { owner_id: String(bad.user.id) })).toMatchObject({ ok: false });
      expect(await bulkEditLearnersAction([learnerId], { owner_id: String(bad.user.id) })).toMatchObject({ ok: false });
    }
    expect(await leadOwner(leadId)).toBe(asha.user.id);
    expect(await bulkEditLearnersAction([learnerId], { owner_id: String(lead2.user.id) })).toMatchObject({ ok: true });
    expect(await leadOwner(leadId)).toBe(lead2.user.id);
    expect(await bulkEditLeadsAction([leadId], { owner_id: String(ravi.user.id) })).toMatchObject({ ok: true });
    expect(await leadOwner(leadId)).toBe(ravi.user.id);
  });

  it("learner edit: refused for level 1 and 4; a learner already with them must be given to someone else", async () => {
    const { learnerId, phone } = await learnerWithLead(asha);
    const edit = (owner: string) => run(() => { current = admin; return updateLearnerAction(learnerId, null as never, form({ name: "L", phone, owner_id: owner })); });
    expect(await edit(String(boss.user.id))).toMatchObject({ fieldErrors: { owner_id: expect.any(String) } });
    expect(await edit(String(custom.user.id))).toMatchObject({ fieldErrors: { owner_id: expect.any(String) } });
    await db.update(s.learners).set({ ownerId: boss.user.id }).where(eq(s.learners.id, learnerId));
    expect(await edit("")).toMatchObject({ fieldErrors: { owner_id: expect.any(String) } });
    expect(await edit(String(ravi.user.id))).toBe("saved");
    expect(await counsellorOf(learnerId)).toBe(ravi.user.id);
  });

  it("create: level 4 is refused as the counsellor, and a level 4 user picking nobody leaves it unassigned", async () => {
    expect(await newLead(admin, { owner_id: String(custom.user.id) })).toMatchObject({ fieldErrors: { owner_id: expect.any(String) } });
    expect(await newLead(admin, { owner_id: String(lead2.user.id) })).toBe("saved");
    expect(await newLead(admin, { owner_id: String(ravi.user.id) })).toBe("saved");
    expect(await newLead(custom, { owner_id: "" })).toBe("saved");
    expect((await db.select().from(s.leads).orderBy(s.leads.id)).slice(-1)[0]!.ownerId).toBeNull();
  });

  it("when the Super Admin adds a lead or learner and picks nobody, it stays unassigned (never theirs)", async () => {
    expect(await newLead(boss, { owner_id: "" })).toBe("saved");
    const [lead] = (await db.select().from(s.leads).orderBy(s.leads.id)).slice(-1);
    expect(lead!.ownerId).toBeNull();
    expect((await db.select().from(s.learners).where(eq(s.learners.id, lead!.learnerId)))[0]!.ownerId).toBeNull();
    expect(await newLead(boss, { owner_id: String(boss.user.id) })).toMatchObject({ fieldErrors: { owner_id: expect.any(String) } });
    expect(await newLead(boss, { owner_id: String(ravi.user.id) })).toBe("saved");
    expect((await db.select().from(s.leads).orderBy(s.leads.id)).slice(-1)[0]!.ownerId).toBe(ravi.user.id);

    current = boss;
    await expect(createLearnerAction(null as never, form({ name: "Solo", phone: "9600000001" }))).rejects.toMatchObject({ url: expect.any(String) });
    expect((await db.select().from(s.learners).where(eq(s.learners.name, "Solo")))[0]!.ownerId).toBeNull();
    expect(await createLearnerAction(null as never, form({ name: "Solo2", phone: "9600000002", owner_id: String(boss.user.id) }))).toMatchObject({ fieldErrors: { owner_id: expect.any(String) } });
  });

  it("imports: a Counsellor column naming level 1 or 4 fails the row; level 2 and 3 pass; 'me' as the Super Admin leaves it unassigned", async () => {
    const { importSpreadsheet } = await import("./importer");
    const opts = { learnersOnly: false, defaultSourceId: null, assign: "me", all: {} };
    const head = ["Learner Name", "Phone", "Counsellor"];
    const r = await importSpreadsheet(boss, [head, ["Imp One", "9500000001", "Boss"], ["Imp Two", "9500000002", "Ravi"], ["Imp Three", "9500000003", ""], ["Imp Four", "9500000004", "Tara"], ["Imp Five", "9500000005", "Second Admin"]], opts);
    expect(r.failed.map((f) => f.row)).toEqual([2, 5]);
    const owner = async (name: string) => (await db.select({ o: s.leads.ownerId }).from(s.leads).innerJoin(s.learners, eq(s.learners.id, s.leads.learnerId)).where(eq(s.learners.name, name)))[0]?.o;
    expect(await owner("Imp Two")).toBe(ravi.user.id);
    expect(await owner("Imp Three")).toBeNull();
    expect(await owner("Imp Five")).toBe(lead2.user.id);
    // By Lead ID too.
    const { learnerId, leadId } = await learnerWithLead(asha);
    for (const bad of ["Boss", "Tara"]) {
      const byId = await importSpreadsheet(admin, [["Lead ID", "Counsellor"], [String(leadId), bad]], opts);
      expect(byId.failed).toHaveLength(1);
    }
    expect(await counsellorOf(learnerId)).toBe(asha.user.id);
    const ok = await importSpreadsheet(admin, [["Lead ID", "Counsellor"], [String(leadId), "Second Admin"]], opts);
    expect(ok.failed).toHaveLength(0);
    expect(await counsellorOf(learnerId)).toBe(lead2.user.id);
  });
});

describe("quotes follow the same counsellor rule", () => {
  const run = async (fn: () => Promise<unknown>) => { try { return await fn(); } catch (e) { if ((e as { url?: string }).url) return "saved"; throw e; } };
  const base = { subject: "Quote", recipient_kind: "other", recipient_name: "Acme", items_json: JSON.stringify([{ name: "Seat", quantity: 1, price: 100, discountKind: "percent", discountValue: 0, taxPercent: 0 }]) };
  const owners = async () => (await db.select().from(s.quotes).orderBy(s.quotes.id)).map((q) => q.ownerId);

  it("create: level 1, level 4 and an inactive user are refused; level 2 and 3 pass; nobody picked by the Super Admin stays unassigned", async () => {
    const { createQuoteAction } = await import("@/app/(app)/quotes/actions");
    const make = (who: Session, owner_id: string) => run(() => { current = who; return createQuoteAction(null as never, form({ ...base, owner_id })); }) as Promise<{ fieldErrors?: Record<string, string> } | "saved">;
    for (const bad of [boss, custom, gone]) expect(await make(admin, String(bad.user.id))).toMatchObject({ fieldErrors: { owner_id: expect.any(String) } });
    expect(await owners()).toHaveLength(0);
    expect(await make(boss, "")).toBe("saved");
    expect(await make(admin, String(ravi.user.id))).toBe("saved");
    expect(await make(admin, String(lead2.user.id))).toBe("saved");
    expect(await owners()).toEqual([null, ravi.user.id, lead2.user.id]);
  });

  it("edit: a quote still with a level 1 or level 4 owner can't be saved until someone else is chosen", async () => {
    const { updateQuoteAction } = await import("@/app/(app)/quotes/actions");
    const [q] = await db.select().from(s.quotes).orderBy(s.quotes.id).limit(1);
    const edit = (owner_id: string) => run(() => { current = admin; return updateQuoteAction(q!.id, null as never, form({ ...base, owner_id })); }) as Promise<{ fieldErrors?: Record<string, string> } | "saved">;
    for (const stuck of [boss, custom]) {
      await db.update(s.quotes).set({ ownerId: stuck.user.id }).where(eq(s.quotes.id, q!.id));
      expect(await edit("")).toMatchObject({ fieldErrors: { owner_id: expect.any(String) } });
      expect(await edit(String(ravi.user.id))).toBe("saved");
      expect((await db.select().from(s.quotes).where(eq(s.quotes.id, q!.id)))[0]!.ownerId).toBe(ravi.user.id);
    }
  });
});

describe("toggleActivityAction says when it refused", () => {
  it("a follow-up toggles; a system entry or a wrong lead is refused with a reason", async () => {
    const { toggleActivityAction } = await import("@/app/(app)/leads/actions");
    const { leadId } = await learnerWithLead(asha);
    const [planned] = await db.insert(s.activities).values({ leadId, userId: admin.user.id, type: "user", title: "Call", startsAt: new Date(), done: false }).returning();
    const [system] = await db.insert(s.activities).values({ leadId, userId: admin.user.id, type: "system", title: "x", done: true }).returning();
    current = admin;
    expect(await toggleActivityAction(planned!.id, leadId, true)).toEqual({ ok: true });
    expect((await db.select().from(s.activities).where(eq(s.activities.id, planned!.id)))[0]!.done).toBe(true);
    expect(await toggleActivityAction(system!.id, leadId, false)).toMatchObject({ ok: false, error: expect.any(String) });
    expect(await toggleActivityAction(planned!.id, 999999, true)).toMatchObject({ ok: false });
  });
});
