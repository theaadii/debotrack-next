import { beforeAll, describe, expect, it, vi } from "vitest";
import { and, eq, like } from "drizzle-orm";
import { db } from "@/db";
import * as s from "@/db/schema";
import type { Session } from "@/lib/auth";
import { importSpreadsheet, type ImportOptions } from "./importer";
import { learnerScope, ownedLearnerScope } from "./scope";
import { isStale, versionOf } from "./version";

vi.mock("@/db", async () => ({ db: await (await import("@/test/pg")).testDb() }));

const as = (id: number, viewScope: "all" | "own") => ({ user: { id, viewScope }, can: () => true }) as unknown as Session;
const OPTS: ImportOptions = { learnersOnly: false, defaultSourceId: null, assign: "me", all: {} };
let admin: Session, asha: Session, ravi: Session;

beforeAll(async () => {
  const [full, own] = await db.insert(s.roles).values([{ name: "Admin", permissionType: "all" }, { name: "Counsellor", viewScope: "own" }]).returning();
  const [a, b, c] = await db.insert(s.users).values([
    { name: "Admin", email: "admin@x.test", roleId: full!.id },
    { name: "Asha", email: "asha@x.test", roleId: own!.id },
    { name: "Ravi", email: "ravi@x.test", roleId: own!.id },
  ]).returning();
  [admin, asha, ravi] = [as(a!.id, "all"), as(b!.id, "own"), as(c!.id, "own")];
  await db.insert(s.pipelineStages).values([{ name: "New", kind: "open", sortOrder: 1 }, { name: "Won", kind: "won", sortOrder: 2 }, { name: "Lost", kind: "lost", sortOrder: 3 }]);
  const [program] = await db.insert(s.programs).values({ name: "Web" }).returning();
  await db.insert(s.batches).values([{ programId: program!.id, name: "Jan", fee: "1000" }, { programId: program!.id, name: "Feb", fee: "1500" }]);
});

const HEAD = ["Learner Name", "Phone", "Program", "Batch"];
const row = (batch: string) => ["Meera", "9876543210", "Web", batch];
const leadsNow = () => db.select().from(s.leads).orderBy(s.leads.id);

describe("import", () => {
  it("adds the learner, the lead and its history", async () => {
    const r = await importSpreadsheet(admin, [HEAD, row("Jan")], OPTS);
    expect(r).toMatchObject({ learnersCreated: 1, leadsCreated: 1, failed: [] });
    const [lead] = await leadsNow();
    expect(lead).toMatchObject({ title: "Web · Jan", courseFee: "1000.00", finalFee: "1000.00" });
    const log = await db.select({ title: s.activities.title }).from(s.activities).orderBy(s.activities.id);
    expect(log.map((l) => l.title)).toEqual(["Lead imported", "Counsellor assigned"]);
  });

  it("skips the same file again, even after the lead is finished, but adds another batch", async () => {
    const [won] = await db.select().from(s.pipelineStages).where(eq(s.pipelineStages.kind, "won"));
    await db.update(s.leads).set({ stageId: won!.id });
    const again = await importSpreadsheet(admin, [HEAD, row("Jan")], OPTS);
    expect(again.leadsCreated).toBe(0);
    expect(again.failed[0]!.reason).toMatch(/already has a lead for this batch/);

    const other = await importSpreadsheet(admin, [HEAD, row("Feb")], OPTS);
    expect(other).toMatchObject({ learnersCreated: 0, leadsCreated: 1 });
  });

  it("updates by Lead ID and writes down what changed", async () => {
    const [lead] = await leadsNow();
    const r = await importSpreadsheet(admin, [["Lead ID", "Discount Type", "Discount", "Stage"], [String(lead!.id), "Fixed", "100", "New"]], OPTS);
    expect(r).toMatchObject({ leadsUpdated: 1, failed: [] });
    const [after] = await db.select().from(s.leads).where(eq(s.leads.id, lead!.id));
    expect(after).toMatchObject({ finalFee: "900.00", closedAt: null });
    const log = await db.select({ comment: s.activities.comment }).from(s.activities).where(eq(s.activities.leadId, lead!.id));
    expect(log.map((l) => l.comment)).toEqual(expect.arrayContaining(["Won → New (import)", "Final fee 1000 → 900 (import)"]));
  });

  it("stops with a message when it runs out of time", async () => {
    const r = await importSpreadsheet(admin, [HEAD, row("Jan")], { ...OPTS, timeBudgetMs: -1 });
    expect(r.rows).toBe(0);
    expect(r.failed[0]!.reason).toMatch(/Import the same file again/);
  });
});

describe("own-scope access to learners", () => {
  const seenBy = async (session: Session, scope = learnerScope) => (await db.select({ id: s.learners.id }).from(s.learners).where(scope(session))).length;

  it("reaches a learner through one of their leads, but only the learner's counsellor may delete", async () => {
    const [learner] = await db.select().from(s.learners);
    await db.update(s.learners).set({ ownerId: asha.user.id }).where(eq(s.learners.id, learner!.id));
    expect(await seenBy(ravi)).toBe(0);
    const [lead] = await leadsNow();
    await db.update(s.leads).set({ ownerId: ravi.user.id }).where(and(eq(s.leads.id, lead!.id)));
    expect(await seenBy(ravi)).toBe(1);
    expect(await seenBy(ravi, ownedLearnerScope)).toBe(0);
    expect(await seenBy(asha, ownedLearnerScope)).toBe(1);
  });
});

describe("stale save check", () => {
  const form = (version: string) => {
    const f = new FormData();
    f.set("version", version);
    return f;
  };

  it("refuses only when a field the form edits has changed", () => {
    const college = { name: "ABC", city: null, website: null };
    const opened = form(versionOf("college", college));
    expect(isStale(opened, "college", { ...college })).toBe(false);
    expect(isStale(opened, "college", { ...college, city: "Pune" })).toBe(true);
    expect(isStale(new FormData(), "college", college)).toBe(false);
  });
});

describe("import options", () => {
  const PEOPLE = ["Learner Name", "Phone"];
  const byName = (name: string) => db.select().from(s.learners).where(eq(s.learners.name, name));

  it("shares rows equally among everyone except the Super Admin", async () => {
    const [superRole] = await db.insert(s.roles).values({ name: "Super Admin", permissionType: "all", level: 1 }).returning();
    const [boss] = await db.insert(s.users).values({ name: "Boss", email: "boss@x.test", roleId: superRole!.id }).returning();
    await db.update(s.roles).set({ level: 2 }).where(eq(s.roles.name, "Admin"));
    const rows = Array.from({ length: 6 }, (_, i) => [`Share ${i}`, `900000010${i}`]);

    const r = await importSpreadsheet(admin, [PEOPLE, ...rows], { ...OPTS, learnersOnly: true, assign: "round_robin_all" });
    expect(r).toMatchObject({ learnersCreated: 6, failed: [] });
    const owners = (await db.select({ o: s.learners.ownerId }).from(s.learners).where(like(s.learners.name, "Share %"))).map((x) => x.o);
    expect(owners).not.toContain(boss!.id);
    for (const who of [admin, asha, ravi]) expect(owners.filter((o) => o === who.user.id)).toHaveLength(2);
  });

  it("takes the program, and optionally its batch, from 'same for every row' over the file's columns", async () => {
    const [web] = await db.select().from(s.programs);
    const [feb] = await db.select().from(s.batches).where(eq(s.batches.name, "Feb"));
    await importSpreadsheet(admin, [PEOPLE, ["Pia", "9111111111"]], { ...OPTS, all: { programId: web!.id, batchId: feb!.id } });
    const [pia] = await byName("Pia");
    expect((await db.select().from(s.leads).where(eq(s.leads.learnerId, pia!.id)))[0]).toMatchObject({ title: "Web · Feb", courseFee: "1500.00" });

    // A program alone leaves the batch to the file.
    await importSpreadsheet(admin, [[...PEOPLE, "Batch"], ["Raj", "9222222222", "Jan"]], { ...OPTS, all: { programId: web!.id } });
    const [raj] = await byName("Raj");
    expect((await db.select().from(s.leads).where(eq(s.leads.learnerId, raj!.id)))[0]).toMatchObject({ title: "Web · Jan" });
  });

  it("tags new learners with the CSV, and a learner already saved keeps the first one", async () => {
    await importSpreadsheet(admin, [PEOPLE, ["Csv One", "9333333333"]], { ...OPTS, learnersOnly: true, csv: { title: "a", code: "A1" } });
    await importSpreadsheet(admin, [PEOPLE, ["Csv One", "9333333333"], ["Csv Two", "9444444444"]], { ...OPTS, learnersOnly: true, csv: { title: "b", code: "B1" } });
    expect((await byName("Csv One"))[0]).toMatchObject({ csvTitle: "a", csvCode: "A1" });
    expect((await byName("Csv Two"))[0]).toMatchObject({ csvTitle: "b", csvCode: "B1" });
    expect((await byName("Pia"))[0]).toMatchObject({ csvCode: null });
  });
});
