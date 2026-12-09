import { beforeAll, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import * as s from "@/db/schema";
import type { Session } from "@/lib/auth";
import type { FormState } from "@/lib/form-state";
import { emailKey, keysFor, phoneKey, splitList } from "@/lib/phone";
import { phoneProblem } from "@/lib/validate";
import { placeFor, insertLearner } from "./learner-service";
import { importSpreadsheet, type ImportOptions } from "./importer";

/**
 * Everything that recognises "this phone / email is already saved": the number normaliser, the lead and learner forms
 * (create and edit), the choice flow (merge / keep separate), the live hint route and the CSV import.
 * Phones are unique per test (num()) so the cases don't leak into each other.
 */

vi.mock("@/db", async () => ({ db: await (await import("@/test/pg")).testDb() }));
let current: Session | null;
vi.mock("@/lib/auth", () => ({ requireSession: async () => current, getSession: async () => current }));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("next/navigation", () => ({ redirect: (url: string) => { throw Object.assign(new Error("redirect"), { url }); } }));

const as = (id: number, viewScope: "all" | "own", level: number, can: (k: string) => boolean = () => true) => ({ user: { id, viewScope, level }, can }) as unknown as Session;
let admin: Session, asha: Session, ravi: Session;
let createLeadAction: typeof import("@/app/(app)/leads/actions").createLeadAction, updateLeadAction: typeof import("@/app/(app)/leads/actions").updateLeadAction;
let createLearnerAction: typeof import("@/app/(app)/learners/actions").createLearnerAction, updateLearnerAction: typeof import("@/app/(app)/learners/actions").updateLearnerAction;
let GET: typeof import("@/app/api/learners/match/route").GET;
let stageId: number;

beforeAll(async () => {
  ({ createLeadAction, updateLeadAction } = await import("@/app/(app)/leads/actions"));
  ({ createLearnerAction, updateLearnerAction } = await import("@/app/(app)/learners/actions"));
  ({ GET } = await import("@/app/api/learners/match/route"));
  const [full, own] = await db.insert(s.roles).values([{ name: "Admin", permissionType: "all", level: 2 }, { name: "Counsellor", viewScope: "own", level: 3 }]).returning();
  const [a, b, c] = await db.insert(s.users).values([
    { name: "Admin", email: "admin@x.test", roleId: full!.id },
    { name: "Asha", email: "asha@x.test", roleId: own!.id },
    { name: "Ravi", email: "ravi@x.test", roleId: own!.id },
  ]).returning();
  [admin, asha, ravi] = [as(a!.id, "all", 2), as(b!.id, "own", 3), as(c!.id, "own", 3)];
  const [stage] = await db.insert(s.pipelineStages).values({ name: "New", kind: "open", sortOrder: 1 }).returning();
  stageId = stage!.id;
  await db.insert(s.programs).values({ name: "Web" });
});

let n = 0;
/** A fresh 10-digit number nobody has used. */
const num = () => `97${String(++n).padStart(8, "0")}`;
const form = (o: Record<string, string>) => { const f = new FormData(); for (const [k, v] of Object.entries({ kind: "student", ...o })) f.set(k, v); return f; };
const learnerCount = async () => (await db.select().from(s.learners)).length;
const leadCount = async () => (await db.select().from(s.leads)).length;
const mk = (name: string, phones: string[], emails: string[], owner: Session) => insertLearner(db, { ...placeFor("student", {}), name, phones, emails, city: null, ownerId: owner.user.id });
const mkLead = async (learnerId: number, owner: Session) => (await db.insert(s.leads).values({ learnerId, stageId, title: "t", ownerId: owner.user.id }).returning())[0]!.id;
const learnerRow = async (id: number) => (await db.select().from(s.learners).where(eq(s.learners.id, id)))[0]!;

type Out = FormState | { saved: string };
/** Runs an action as `who`: the form state it returns, or { saved: url } when it went on to the redirect. */
async function run(who: Session, call: () => Promise<FormState>): Promise<Out> {
  current = who;
  try { return await call(); } catch (e) { if ((e as { url?: string }).url) return { saved: (e as { url: string }).url }; throw e; }
}
const newLead = (who: Session, o: Record<string, string>) => run(who, () => createLeadAction(null as never, form({ name: "New Person", ...o })));
const editLead = (who: Session, id: number, o: Record<string, string>) => run(who, () => updateLeadAction(id, null as never, form(o)));
const newLearner = (who: Session, o: Record<string, string>) => run(who, () => createLearnerAction(null as never, form({ name: "New Learner", ...o })));
const editLearner = (who: Session, id: number, o: Record<string, string>) => run(who, () => updateLearnerAction(id, null as never, form(o)));

const isSaved = (r: Out): r is { saved: string } => "saved" in r;
/** Asserts the action stopped to ask, and returns what it asked. */
function asked(r: Out) {
  expect(r, JSON.stringify(r)).not.toHaveProperty("saved");
  const d = (r as FormState).duplicate;
  expect(d, JSON.stringify(r)).toBeDefined();
  return d!;
}
const pick = (d: { seen: string }, choice: "merge" | "separate", id?: number) => ({ match_choice: choice, match_seen: d.seen, ...(id ? { match_id: String(id) } : {}) });

// ---------------------------------------------------------------- 1. the number normaliser
describe("phoneKey / emailKey / splitList", () => {
  const same = (...forms: string[]) => { for (const f of forms) expect(phoneKey(f), f).toBe("9876543210"); };
  it("one key whatever the formatting", () => same("9876543210", "+91 98765 43210", "+91-98765-43210", "098765 43210", "+91 (98765) 43210", "919876543210", "0091 9876543210", " 98765\t43210 "));
  it("other country codes keep the last 10 digits (11-12 digit numbers)", () => {
    expect(phoneKey("+44 7911 123456")).toBe("7911123456");
    expect(phoneKey("+1 (415) 555-2671")).toBe("4155552671");
    expect(phoneKey("+971 50 123 4567")).toBe("1501234567"); // 12 digits: the country code's last digit stays in the key
  });
  it("short numbers: under 7 digits are not a key; 7-9 digits are kept whole", () => {
    expect(phoneKey("123456")).toBeNull();
    expect(phoneKey("")).toBeNull();
    expect(phoneKey("2212345")).toBe("2212345");
    expect(phoneKey("987654321")).toBe("987654321");
    // Known limit: a local landline typed with and without its STD code are different keys (not matched).
    expect(phoneKey("044 2345 6789")).not.toBe(phoneKey("2345 6789"));
  });
  it("letters and non-ASCII digits are not read as digits", () => {
    expect(phoneKey("abc")).toBeNull();
    expect(phoneKey("९८७६५४३२१०")).toBeNull(); // Devanagari digits
  });
  it("the validator refuses what the key would misread (extensions, letters, Devanagari, too short / long)", () => {
    for (const bad of ["98765 43210 x123", "98765 43210 ext 5", "९८७६५४३२१०", "12345", "1234567890123456", "call me", "98765/43210"]) expect(phoneProblem(bad), bad).not.toBeNull();
    for (const ok of ["+91 98765 43210", "+91 (98765) 43210", "98765.43210", "098765-43210"]) expect(phoneProblem(ok), ok).toBeNull();
    // "(+91) ..." is refused with a message (the + must lead), so it can never be saved under another key.
    expect(phoneProblem("(+91) 98765 43210")).not.toBeNull();
  });
  it("splitList splits on comma, slash, semicolon and newline", () => {
    expect(splitList("98765 43210, 90000 00001/9111111111;9222222222\n9333333333 ,,")).toEqual(["98765 43210", "90000 00001", "9111111111", "9222222222", "9333333333"]);
  });
  it("the same number twice in one entry is one key", () => expect(keysFor(["9876543210", "+91 98765 43210"], []).phoneKeys).toEqual(["9876543210"]));
  it("emails: case and spaces ignored; plus-addressing is NOT folded (a different address)", () => {
    expect(emailKey("  MEERA@X.test ")).toBe("meera@x.test");
    expect(emailKey("meera+crm@x.test")).toBe("meera+crm@x.test");
    expect(emailKey("not-an-email")).toBeNull();
  });
});

// ---------------------------------------------------------------- 2. lead form, create: what counts as "already saved"
describe("createLeadAction: recognising an existing contact", () => {
  let phone: string, mine: number;
  beforeAll(async () => { phone = num(); mine = await mk("Meera", [`+91 ${phone.slice(0, 5)} ${phone.slice(5)}`], ["Meera@X.test"], asha); await mkLead(mine, asha); await mkLead(mine, asha); });

  /** Must stop and ask, naming `mine`, creating neither learner nor lead. */
  const asksAbout = async (o: Record<string, string>, who: Session = asha) => {
    const [l, d] = [await learnerCount(), await leadCount()];
    const q = asked(await newLead(who, o));
    expect(q.matches.map((m) => m.id)).toContain(mine);
    expect([await learnerCount(), await leadCount()]).toEqual([l, d]);
    return q;
  };

  it("exact, bare, dashes, dots, +91, 0-prefix, 0091, parentheses", async () => {
    const p = phone;
    for (const typed of [`+91 ${p.slice(0, 5)} ${p.slice(5)}`, p, `${p.slice(0, 5)}-${p.slice(5)}`, `${p.slice(0, 5)}.${p.slice(5)}`, `+91${p}`, `0${p}`, `0091${p}`, `+91 (${p.slice(0, 5)}) ${p.slice(5)}`, `91${p}`]) await asksAbout({ phone: typed });
  });
  it("several numbers typed: comma, slash, semicolon", async () => {
    for (const sep of [", ", "/", "; "]) await asksAbout({ phone: `${num()}${sep}${phone}` });
  });
  it("the same number typed twice lists the learner once", async () => {
    const q = await asksAbout({ phone: `${phone}, +91 ${phone}` });
    expect(q.matches.filter((m) => m.id === mine)).toHaveLength(1);
  });
  it("shows the lead count of the learner (two leads)", async () => { expect((await asksAbout({ phone })).matches.find((m) => m.id === mine)!.details).toContain("2 leads"); });
  it("a learner with no leads still counts", async () => {
    const p = num(); const bare = await mk("Bare", [p], [], asha);
    expect(asked(await newLead(asha, { phone: p })).matches.map((m) => m.id)).toEqual([bare]);
  });
  it("email: case and surrounding spaces ignored", async () => { await asksAbout({ phone: "", email: "  MEERA@x.TEST " }); });
  it("email: plus-addressing is a different address (not matched)", async () => { expect(await newLead(asha, { email: "meera+2@x.test" })).toHaveProperty("saved"); });
  it("a professional lead with a student's number asks too", async () => { await asksAbout({ phone, kind: "professional", company: "Acme" }); });
  it("a number matching two learners lists both, the person's own first", async () => {
    const p = num(); const [theirs, own] = [await mk("Theirs", [p], [], ravi), await mk("Own", [p], [], asha)];
    expect(asked(await newLead(asha, { phone: p })).matches.map((m) => [m.id, m.open])).toEqual([[own, true], [theirs, false]]);
  });
  it("matches by phone OR email: a new phone with a known email asks", async () => { await asksAbout({ phone: num(), email: "meera@x.test" }); });
  it("a deleted learner's number is free again (no soft delete exists)", async () => {
    const p = num(); const gone = await mk("Gone", [p], [], asha);
    await asks_then_delete(p, gone);
  });
  async function asks_then_delete(p: string, id: number) {
    asked(await newLead(asha, { phone: p }));
    await db.delete(s.learners).where(eq(s.learners.id, id));
    expect(await newLead(asha, { phone: p })).toHaveProperty("saved");
  }
  it("nobody has it: saves with no question", async () => {
    const before = await learnerCount();
    expect(await newLead(asha, { phone: num() })).toHaveProperty("saved");
    expect(await learnerCount()).toBe(before + 1);
  });
  it("junk phones are refused as field errors, never saved (letters, extension, Devanagari)", async () => {
    for (const bad of ["98765x123", `${phone} ext 12`, "९८७६५४३२१०"]) {
      const r = await newLead(asha, { phone: bad });
      expect((r as FormState).fieldErrors?.phone, bad).toBeTruthy();
    }
  });
});

// ---------------------------------------------------------------- 3. the choice flow
describe("choice flow: match_seen / match_choice / match_id", () => {
  it("merge links the new lead to the existing learner and adds the new number; no second learner", async () => {
    const [p, extra] = [num(), num()];
    const x = await mk("Merge Target", [p], [], asha);
    const d = asked(await newLead(asha, { phone: `${p}, ${extra}` }));
    expect(d.merge).toBeDefined();
    const before = await learnerCount();
    const r = await newLead(asha, { phone: `${p}, ${extra}`, ...pick(d, "merge", x) });
    expect(r).toHaveProperty("saved");
    expect(await learnerCount()).toBe(before);
    const [lead] = await db.select().from(s.leads).where(eq(s.leads.learnerId, x));
    expect(lead).toBeDefined();
    expect((await learnerRow(x)).phones).toEqual([p, extra]);
  });

  it("keep separate creates a new learner carrying the same number", async () => {
    const p = num(); const x = await mk("Orig", [p], [], asha);
    const d = asked(await newLead(asha, { phone: p, name: "Twin" }));
    expect(await newLead(asha, { phone: p, name: "Twin", ...pick(d, "separate") })).toHaveProperty("saved");
    const twins = await db.select().from(s.learners).where(eq(s.learners.name, "Twin"));
    expect(twins).toHaveLength(1);
    expect(twins[0]!.id).not.toBe(x);
    expect(twins[0]!.phoneKeys).toEqual([phoneKey(p)]);
  });

  it("a plain re-submit (dialog dismissed with Esc, then Save again) asks again", async () => {
    const p = num(); await mk("Esc", [p], [], asha);
    asked(await newLead(asha, { phone: p }));
    asked(await newLead(asha, { phone: p })); // same form, no match_* fields: nothing was decided
  });

  it("a choice with no match_seen, or a different one, is not a decision", async () => {
    const p = num(); const x = await mk("NoSeen", [p], [], asha);
    asked(await newLead(asha, { phone: p, match_choice: "separate" }));
    asked(await newLead(asha, { phone: p, match_choice: "separate", match_seen: "999999" }));
    asked(await newLead(asha, { phone: p, match_choice: "merge", match_id: String(x), match_seen: "" }));
  });

  it("unknown choice value is not a decision", async () => {
    const p = num(); await mk("Odd", [p], [], asha);
    const d = asked(await newLead(asha, { phone: p }));
    asked(await newLead(asha, { phone: p, match_choice: "yes", match_seen: d.seen }));
    asked(await newLead(asha, { phone: p, match_choice: "SEPARATE", match_seen: d.seen }));
  });

  it("stale match_seen: after seeing the prompt, a CHANGED phone that matches someone else asks again", async () => {
    const [a, b] = [num(), num()];
    await mk("First", [a], [], asha); const second = await mk("Second", [b], [], asha);
    const d = asked(await newLead(asha, { phone: a }));
    const before = await learnerCount();
    const r = asked(await newLead(asha, { phone: b, ...pick(d, "separate") }));
    expect(r.matches.map((m) => m.id)).toEqual([second]);
    expect(r.seen).not.toBe(d.seen);
    expect(await learnerCount()).toBe(before);
  });

  it("stale match_seen: a changed phone that matches the same learner plus another asks again", async () => {
    const [a, b] = [num(), num()];
    const one = await mk("One", [a], [], asha); await mk("Two", [a, b], [], asha);
    // the prompt for `b` alone would list only Two; seen for `a` lists both. Mixing them must not pass.
    const dA = asked(await newLead(asha, { phone: a }));
    const dB = asked(await newLead(asha, { phone: b }));
    expect(dA.seen).not.toBe(dB.seen);
    asked(await newLead(asha, { phone: b, ...pick(dA, "separate") }));
    asked(await newLead(asha, { phone: a, ...pick(dB, "separate") }));
    expect(one).toBeGreaterThan(0);
  });

  it("changed to a number nobody has: saves (nothing to ask)", async () => {
    const p = num(); await mk("Changed", [p], [], asha);
    const d = asked(await newLead(asha, { phone: p }));
    expect(await newLead(asha, { phone: num(), ...pick(d, "separate") })).toHaveProperty("saved");
  });

  it("a third person gets the number between the prompt and the answer: asks again", async () => {
    const p = num(); await mk("Early", [p], [], asha);
    const d = asked(await newLead(asha, { phone: p }));
    await mk("Late", [p], [], asha);
    asked(await newLead(asha, { phone: p, ...pick(d, "separate") }));
  });

  it("tampered merge into another counsellor's learner is refused (and nothing saved)", async () => {
    const p = num(); const [mineId, theirs] = [await mk("Mine", [p], [], asha), await mk("Theirs", [p], [], ravi)];
    const d = asked(await newLead(asha, { phone: p }));
    const [l, d0] = [await learnerCount(), await leadCount()];
    asked(await newLead(asha, { phone: p, ...pick(d, "merge", theirs) }));
    expect([await learnerCount(), await leadCount()]).toEqual([l, d0]);
    expect(mineId).toBeGreaterThan(0);
  });

  it("only another counsellor's learner matches: no merge offered, details hidden; merge attempt refused; keep separate works", async () => {
    const p = num(); const theirs = await mk("Hidden Person", [p], ["hidden@x.test"], ravi);
    const d = asked(await newLead(asha, { phone: p }));
    expect(d.merge).toBeUndefined();
    expect(JSON.stringify(d)).not.toContain(p);
    expect(JSON.stringify(d)).not.toContain("hidden@x.test");
    asked(await newLead(asha, { phone: p, ...pick(d, "merge", theirs) }));
    expect(await newLead(asha, { phone: p, ...pick(d, "separate") })).toHaveProperty("saved");
  });

  it("merge into a learner id that is not in the list at all (an unrelated learner) is refused", async () => {
    const p = num(); await mk("Listed", [p], [], asha); const other = await mk("Unrelated", [num()], [], asha);
    const d = asked(await newLead(asha, { phone: p }));
    asked(await newLead(asha, { phone: p, ...pick(d, "merge", other) }));
  });

  it("merge with a missing / garbage match_id is refused", async () => {
    const p = num(); await mk("Listed2", [p], [], asha);
    const d = asked(await newLead(asha, { phone: p }));
    asked(await newLead(asha, { phone: p, ...pick(d, "merge") }));
    asked(await newLead(asha, { phone: p, ...pick(d, "merge"), match_id: "abc" }));
    asked(await newLead(asha, { phone: p, ...pick(d, "merge"), match_id: "-1" }));
  });

  it("double submit of 'keep separate': the second copy of the same post asks again instead of making a third learner", async () => {
    const p = num(); await mk("Dbl", [p], [], asha);
    const d = asked(await newLead(asha, { phone: p, name: "Dbl Twin" }));
    const post = { phone: p, name: "Dbl Twin", ...pick(d, "separate") };
    expect(await newLead(asha, post)).toHaveProperty("saved");
    const before = await learnerCount();
    asked(await newLead(asha, post));
    expect(await learnerCount()).toBe(before);
  });

  it("an administrator is asked as well, and may merge into anyone's learner", async () => {
    const p = num(); const theirs = await mk("Anyone", [p], [], ravi);
    const d = asked(await newLead(admin, { phone: p }));
    expect(d.matches[0]).toMatchObject({ id: theirs, open: true });
    expect(await newLead(admin, { phone: p, ...pick(d, "merge", theirs) })).toHaveProperty("saved");
  });
});

// ---------------------------------------------------------------- 4. lead form with a learner already picked (Create lead from a learner's page)
describe("createLeadAction with learner_id", () => {
  it("their own saved numbers, in any format, ask nothing", async () => {
    const p = num(); const x = await mk("Picked", [p], ["picked@x.test"], asha);
    const r = await newLead(asha, { learner_id: String(x), name: "Picked", phone: `+91 ${p}`, email: "PICKED@x.test" });
    expect(r).toHaveProperty("saved");
    expect((await db.select().from(s.leads).where(eq(s.leads.learnerId, x)))).toHaveLength(1);
  });
  it("a number someone else has asks, and offers no merge", async () => {
    const [p, q] = [num(), num()]; const x = await mk("Picked2", [p], [], asha); await mk("Else", [q], [], asha);
    const d = asked(await newLead(asha, { learner_id: String(x), phone: `${p}, ${q}` }));
    expect(d.merge).toBeUndefined();
    expect(d.matches.map((m) => m.name)).toEqual(["Else"]);
  });
  it("a tampered merge in the picked path is ignored; keep separate adds the number to the picked learner", async () => {
    const [p, q] = [num(), num()]; const x = await mk("Picked3", [p], [], asha); const else_ = await mk("Else3", [q], [], asha);
    const d = asked(await newLead(asha, { learner_id: String(x), phone: `${p}, ${q}` }));
    asked(await newLead(asha, { learner_id: String(x), phone: `${p}, ${q}`, ...pick(d, "merge", else_) }));
    expect(await newLead(asha, { learner_id: String(x), phone: `${p}, ${q}`, ...pick(d, "separate") })).toHaveProperty("saved");
    expect((await learnerRow(x)).phones).toEqual([p, q]);
    expect((await db.select().from(s.leads).where(eq(s.leads.learnerId, else_)))).toHaveLength(0);
  });
  it("a learner_id outside the person's scope is not trusted: their number still asks (name only)", async () => {
    const p = num(); const theirs = await mk("Out Of Scope", [p], [], ravi);
    const d = asked(await newLead(asha, { learner_id: String(theirs), phone: p }));
    expect(d.matches[0]).toMatchObject({ id: theirs, open: false });
  });
  it("a learner_id that does not exist falls back to the normal flow", async () => {
    const p = num(); const x = await mk("Real", [p], [], asha);
    expect(asked(await newLead(asha, { learner_id: "99999999", phone: p })).matches.map((m) => m.id)).toEqual([x]);
  });
});

// ---------------------------------------------------------------- 5. lead edit
describe("updateLeadAction: editing the phone", () => {
  const setup = async (owner: Session = asha) => { const p = num(); const x = await mk("Editable", [p], ["ed@x.test"], owner); return { p, x, lead: await mkLead(x, owner) }; };
  const edit = (who: Session, lead: number, o: Record<string, string>) => editLead(who, lead, { name: "Editable", ...o });

  it("re-saving its own number (any format) asks nothing", async () => {
    const { p, lead } = await setup();
    for (const typed of [p, `+91 ${p}`, `0${p}`, `${p.slice(0, 5)}-${p.slice(5)}`]) expect(await edit(asha, lead, { phone: typed, email: "ED@x.test" }), typed).toHaveProperty("saved");
  });
  it("the same number on the same learner's OTHER lead asks nothing", async () => {
    const { p, x } = await setup(); const second = await mkLead(x, asha);
    expect(await edit(asha, second, { phone: p, email: "ed@x.test" })).toHaveProperty("saved");
  });
  it("two numbers typed twice: own + own again is still own", async () => {
    const { p, lead } = await setup();
    expect(await edit(asha, lead, { phone: `${p}, +91 ${p}`, email: "ed@x.test" })).toHaveProperty("saved");
  });
  it("adding a number another learner has asks; only the added one is asked about", async () => {
    const { p, lead } = await setup(); const q = num(); const other = await mk("Holder", [q], [], asha);
    const d = asked(await edit(asha, lead, { phone: `${p}, ${q}`, email: "ed@x.test" }));
    expect(d.matches.map((m) => m.id)).toEqual([other]);
  });
  it("keep separate saves the number on this lead's learner", async () => {
    const { p, x, lead } = await setup(); const q = num(); await mk("Holder2", [q], [], asha);
    const d = asked(await edit(asha, lead, { phone: `${p}, ${q}`, email: "ed@x.test" }));
    expect(await edit(asha, lead, { phone: `${p}, ${q}`, email: "ed@x.test", ...pick(d, "separate") })).toHaveProperty("saved");
    expect((await learnerRow(x)).phoneKeys).toEqual([phoneKey(p), phoneKey(q)]);
  });
  it("merge moves the lead to the other learner", async () => {
    const { p, x, lead } = await setup(); const q = num(); const other = await mk("Holder3", [q], [], asha);
    const d = asked(await edit(asha, lead, { phone: `${p}, ${q}`, email: "ed@x.test" }));
    expect(d.merge).toBeDefined();
    expect(await edit(asha, lead, { phone: `${p}, ${q}`, email: "ed@x.test", ...pick(d, "merge", other) })).toHaveProperty("saved");
    expect((await db.select().from(s.leads).where(eq(s.leads.id, lead)))[0]!.learnerId).toBe(other);
    expect((await learnerRow(x)).phones).toEqual([p]); // the old learner keeps only their own
  });
  it("a number only another counsellor has: asks (name only, no merge); tampered merge refused", async () => {
    const { p, lead } = await setup(); const q = num(); const theirs = await mk("Theirs", [q], [], ravi);
    const d = asked(await edit(asha, lead, { phone: `${p}, ${q}`, email: "ed@x.test" }));
    expect(d.merge).toBeUndefined();
    asked(await edit(asha, lead, { phone: `${p}, ${q}`, email: "ed@x.test", ...pick(d, "merge", theirs) }));
  });
  it("adding an email another learner has asks", async () => {
    const { p, lead } = await setup(); await mk("MailHolder", [num()], ["held@x.test"], asha);
    asked(await edit(asha, lead, { phone: p, email: "ed@x.test, HELD@x.test" }));
  });
  it("stale seen on edit: changed number matching someone else asks again", async () => {
    const { p, lead } = await setup(); const [q, r] = [num(), num()]; await mk("H1", [q], [], asha); await mk("H2", [r], [], asha);
    const d = asked(await edit(asha, lead, { phone: `${p}, ${q}`, email: "ed@x.test" }));
    asked(await edit(asha, lead, { phone: `${p}, ${r}`, email: "ed@x.test", ...pick(d, "separate") }));
  });
});

// ---------------------------------------------------------------- 6. learner form
describe("createLearnerAction / updateLearnerAction", () => {
  it("create: existing phone asks; merge goes to the existing learner and makes no new one", async () => {
    const [p, extra] = [num(), num()]; const x = await mk("Base", [p], [], asha);
    const d = asked(await newLearner(asha, { phone: `${p}, ${extra}` }));
    const before = await learnerCount();
    const r = await newLearner(asha, { phone: `${p}, ${extra}`, ...pick(d, "merge", x) });
    expect(r).toEqual({ saved: `/learners/${x}?saved=updated` });
    expect(await learnerCount()).toBe(before);
    expect((await learnerRow(x)).phones).toEqual([p, extra]);
  });
  it("create: keep separate makes a second learner; tampered merge into another counsellor's refused", async () => {
    const p = num(); const theirs = await mk("Theirs", [p], [], ravi);
    const d = asked(await newLearner(asha, { phone: p }));
    expect(d.merge).toBeUndefined();
    asked(await newLearner(asha, { phone: p, ...pick(d, "merge", theirs) }));
    const before = await learnerCount();
    expect(await newLearner(asha, { phone: p, ...pick(d, "separate") })).toHaveProperty("saved");
    expect(await learnerCount()).toBe(before + 1);
  });
  it("create: email only, case ignored", async () => {
    await mk("Mailer", [num()], ["mailer@x.test"], asha);
    asked(await newLearner(asha, { phone: "", email: " MAILER@X.test" }));
  });
  it("create: stale seen with a changed number asks again", async () => {
    const [a, b] = [num(), num()]; await mk("A", [a], [], asha); await mk("B", [b], [], asha);
    const d = asked(await newLearner(asha, { phone: a }));
    asked(await newLearner(asha, { phone: b, ...pick(d, "separate") }));
  });
  it("edit: own number in another format asks nothing", async () => {
    const p = num(); const x = await mk("Own", [p], [], asha);
    expect(await editLearner(asha, x, { name: "Own", phone: `+91 ${p}` })).toHaveProperty("saved");
  });
  it("edit: adding someone else's number asks (no merge offered); keep separate saves; tampered merge refused", async () => {
    const [p, q] = [num(), num()]; const x = await mk("Edit1", [p], [], asha); const other = await mk("Holder", [q], [], asha);
    const d = asked(await editLearner(asha, x, { name: "Edit1", phone: `${p}, ${q}` }));
    expect(d.merge).toBeUndefined();
    asked(await editLearner(asha, x, { name: "Edit1", phone: `${p}, ${q}`, ...pick(d, "merge", other) }));
    expect((await learnerRow(x)).phones).toEqual([p]);
    expect(await editLearner(asha, x, { name: "Edit1", phone: `${p}, ${q}`, ...pick(d, "separate") })).toHaveProperty("saved");
    expect((await learnerRow(x)).phoneKeys).toEqual([phoneKey(p), phoneKey(q)]);
  });
  it("edit: replacing the number with a duplicate of another learner's asks", async () => {
    const [p, q] = [num(), num()]; const x = await mk("Edit2", [p], [], asha); await mk("Holder2", [q], [], asha);
    asked(await editLearner(asha, x, { name: "Edit2", phone: q }));
  });
  it("keys are always rewritten with the phones on edit (so the next lookup finds the new number)", async () => {
    const [p, q] = [num(), num()]; const x = await mk("Edit3", [p], [], asha);
    expect(await editLearner(asha, x, { name: "Edit3", phone: q })).toHaveProperty("saved");
    asked(await newLead(asha, { phone: q }));
    expect(await newLead(asha, { phone: p })).toHaveProperty("saved"); // the old number was released
  });
});

// ---------------------------------------------------------------- 7. the live hint route
describe("GET /api/learners/match", () => {
  const call = async (who: Session | null, q: Record<string, string>) => { current = who; const r = await GET(new Request(`http://x.test/api/learners/match?${new URLSearchParams(q)}`)); return { status: r.status, body: await r.json() }; };

  it("signed out: 401; a role with no learner / lead permission: 403", async () => {
    expect((await call(null, { phone: num() })).status).toBe(401);
    expect((await call(as(asha.user.id, "own", 3, () => false), { phone: num() })).status).toBe(403);
  });
  it("finds a learner whatever the formatting and returns id, name, phones, enquiries", async () => {
    const p = num(); const x = await mk("Hinted", [`+91 ${p}`], [], asha); await mkLead(x, asha);
    for (const typed of [p, `+91 ${p}`, `0${p}`, `${p.slice(0, 5)}-${p.slice(5)}`, `${num()}, ${p}`]) {
      const r = await call(asha, { phone: typed });
      expect(r, typed).toEqual({ status: 200, body: { match: { id: x, name: "Hinted", phones: [`+91 ${p}`], enquiries: 1 } } });
    }
  });
  it("finds by email, ignoring case", async () => {
    const x = await mk("Mail Hint", [num()], ["hint@x.test"], asha);
    expect((await call(asha, { email: "HINT@x.TEST" })).body.match?.id).toBe(x);
  });
  it("no match / too short / junk: { match: null }", async () => {
    expect((await call(asha, { phone: num() })).body).toEqual({ match: null });
    expect((await call(asha, { phone: "123" })).body).toEqual({ match: null });
    expect((await call(asha, { phone: "abc", email: "nope" })).body).toEqual({ match: null });
    expect((await call(asha, {})).body).toEqual({ match: null });
  });
  it("scope: a counsellor is not told about another counsellor's learner (the save-time prompt still names them); admin is", async () => {
    const p = num(); const x = await mk("Not Yours", [p], [], ravi);
    expect((await call(asha, { phone: p })).body).toEqual({ match: null });
    expect((await call(admin, { phone: p })).body.match?.id).toBe(x);
  });
  it("except skips the learner being edited", async () => {
    const p = num(); const x = await mk("Self", [p], [], asha);
    expect((await call(asha, { phone: p, except: String(x) })).body).toEqual({ match: null });
    expect((await call(asha, { phone: p, except: "abc" })).body.match?.id).toBe(x);
  });
  it("returns the OLDEST match when several learners have the number", async () => {
    const p = num(); const first = await mk("Older", [p], [], asha); await mk("Newer", [p], [], asha);
    expect((await call(asha, { phone: p })).body.match.id).toBe(first);
  });
  it("a role with only leads.create (no learners.view) still gets the hint", async () => {
    const p = num(); const x = await mk("Lead Creator", [p], [], asha);
    const onlyLeads = as(asha.user.id, "own", 3, (k) => k === "leads.create");
    expect((await call(onlyLeads, { phone: p })).body.match?.id).toBe(x);
  });
});

// ---------------------------------------------------------------- 8. CSV import
describe("importSpreadsheet: existing contacts", () => {
  const OPTS: ImportOptions = { learnersOnly: false, defaultSourceId: null, assign: "me", all: {} };
  const HEAD = ["Learner Name", "Phone", "Email", "Program"];
  const imp = (who: Session, rows: string[][], o: Partial<ImportOptions> = {}) => importSpreadsheet(who, [HEAD, ...rows], { ...OPTS, ...o });

  it("the same person twice in one file (different formatting): one learner, one lead, the 2nd row is refused", async () => {
    const p = num(); const [l0, d0] = [await learnerCount(), await leadCount()];
    const r = await imp(admin, [["Twice", p, "", "Web"], ["Twice", `+91 ${p.slice(0, 5)}-${p.slice(5)}`, "", "Web"]]);
    expect(r).toMatchObject({ rows: 2, learnersCreated: 1, leadsCreated: 1 });
    expect(r.failed.map((f) => f.row)).toEqual([3]);
    expect([await learnerCount() - l0, await leadCount() - d0]).toEqual([1, 1]);
  });
  it("learners-only file with the same phone twice: one learner", async () => {
    const p = num(); const l0 = await learnerCount();
    const r = await imp(admin, [["Dup A", p, "", ""], ["Dup B", `0${p}`, "", ""]], { learnersOnly: true });
    expect(r.learnersCreated).toBe(1);
    expect(await learnerCount() - l0).toBe(1);
  });
  it("a row matching an existing learner (by phone or by email) makes no new learner and adds a lead to them", async () => {
    const p = num(); const x = await mk("Existing", [p], ["exist@x.test"], admin);
    const l0 = await learnerCount();
    const r = await imp(admin, [["Existing", `+91 ${p}`, "", "Web"]]);
    expect(r).toMatchObject({ learnersCreated: 0, leadsCreated: 1, failed: [] });
    const [byMail] = [await imp(admin, [["Someone Else Entirely", "", "EXIST@x.test", ""]], { learnersOnly: true })];
    expect(byMail.learnersCreated).toBe(0);
    expect(await learnerCount()).toBe(l0);
    expect((await db.select().from(s.leads).where(eq(s.leads.learnerId, x)))).toHaveLength(1);
  });
  it("a second phone on a matching row is added to the existing learner (and then recognised)", async () => {
    const [p, q] = [num(), num()]; const x = await mk("Grows", [p], [], admin);
    await imp(admin, [["Grows", `${p} / ${q}`, "", ""]], { learnersOnly: true });
    expect((await learnerRow(x)).phoneKeys).toEqual([phoneKey(p), phoneKey(q)]);
  });
  it("a number the other learner already holds is not copied onto a matched learner", async () => {
    const [p, q] = [num(), num()]; const x = await mk("Matched", [p], [], admin); const holder = await mk("Holder", [q], [], admin);
    await imp(admin, [["Matched", `${p}, ${q}`, "", ""]], { learnersOnly: true });
    expect((await learnerRow(x)).phones).toEqual([p]);
    expect((await learnerRow(holder)).phones).toEqual([q]);
  });
  // The forms ask about another counsellor's learner; the import can't ask, so an 'own' counsellor's row is refused instead.
  it("an 'own' counsellor's row whose number belongs to another counsellor's learner is NOT silently saved as a second learner", async () => {
    const p = num(); await mk("Ravi's", [p], [], ravi);
    const l0 = await learnerCount();
    const r = await imp(asha, [["Same Person", p, "", ""]], { learnersOnly: true });
    expect(await learnerCount()).toBe(l0);
    expect(r.failed).toHaveLength(1);
    expect(r.failed[0]!.reason).not.toContain(p);
  });
  it("same refusal in a leads import (phone or email), with no learner and no lead made; the message names nobody", async () => {
    const [p, q] = [num(), num()]; await mk("Ravi Secret Person", [p, q], ["secret.person@x.test"], ravi);
    const [l0, d0] = [await learnerCount(), await leadCount()];
    const r = await imp(asha, [["Row A", `+91 ${p.slice(0, 5)}-${p.slice(5)}`, "", "Web"], ["Row B", "", "SECRET.person@x.test", "Web"]]);
    expect(r).toMatchObject({ rows: 2, learnersCreated: 0, leadsCreated: 0 });
    expect(r.failed.map((f) => f.row)).toEqual([2, 3]);
    expect([await learnerCount(), await leadCount()]).toEqual([l0, d0]);
    for (const f of r.failed) {
      expect(f.reason).toContain("Another counsellor");
      for (const leak of ["Secret", "Ravi", p, q, p.slice(5), "secret.person"]) expect(f.reason.toLowerCase(), leak).not.toContain(leak.toLowerCase());
    }
  });
  it("a refused row does not stop the rest of the file", async () => {
    const [p, fresh] = [num(), num()]; await mk("Ravi's 2", [p], [], ravi);
    const r = await imp(asha, [["Blocked", p, "", ""], ["Fine", fresh, "", ""]], { learnersOnly: true });
    expect(r).toMatchObject({ rows: 2, learnersCreated: 1 });
    expect(r.failed.map((f) => f.row)).toEqual([2]);
    expect((await db.select().from(s.learners).where(eq(s.learners.name, "Fine")))).toHaveLength(1);
  });
  it("an administrator importing the same row still merges into the other counsellor's learner", async () => {
    const p = num(); const x = await mk("Ravi's 3", [p], [], ravi); const l0 = await learnerCount();
    const r = await imp(admin, [["Ravi's 3", p, "", "Web"]]);
    expect(r).toMatchObject({ learnersCreated: 0, leadsCreated: 1, failed: [] });
    expect(await learnerCount()).toBe(l0);
    expect((await db.select().from(s.leads).where(eq(s.leads.learnerId, x)))).toHaveLength(1);
  });
  it("an 'own' counsellor's row matching their OWN learner still merges", async () => {
    const p = num(); const x = await mk("Asha's", [p], [], asha); const l0 = await learnerCount();
    const r = await imp(asha, [["Asha's", p, "", "Web"]]);
    expect(r).toMatchObject({ learnersCreated: 0, leadsCreated: 1, failed: [] });
    expect(await learnerCount()).toBe(l0);
    expect((await db.select().from(s.leads).where(eq(s.leads.learnerId, x)))).toHaveLength(1);
  });
  it("an 'own' counsellor's learner reached through a lead they own is in scope: merges", async () => {
    const p = num(); const x = await mk("Shared", [p], [], ravi); await mkLead(x, asha); const l0 = await learnerCount();
    const r = await imp(asha, [["Shared", p, "", ""]], { learnersOnly: true });
    expect(r.failed).toEqual([]);
    expect(await learnerCount()).toBe(l0);
  });
  it("an 'own' counsellor's file with the same new person twice: first saved, second refused as before (not as 'another counsellor')", async () => {
    const p = num();
    const r = await imp(asha, [["Twice Own", p, "", "Web"], ["Twice Own", p, "", "Web"]]);
    expect(r).toMatchObject({ learnersCreated: 1, leadsCreated: 1 });
    expect(r.failed.map((f) => f.row)).toEqual([3]);
    expect(r.failed[0]!.reason).toContain("already has an open lead");
  });
  it("a row with an extension / letters in the phone is refused, not read as a different number", async () => {
    const l0 = await learnerCount();
    const r = await imp(admin, [["Letters", "98765 43210 x123", "", ""]], { learnersOnly: true });
    expect(r.failed).toHaveLength(1);
    expect(await learnerCount()).toBe(l0);
  });
});
