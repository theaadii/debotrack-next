import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import * as s from "@/db/schema";
import type { Session } from "@/lib/auth";
import { ADMIN_LEVEL, COUNSELLOR_LEVEL, SUPER_LEVEL } from "@/lib/permissions";
import { SEND_BATCH } from "@/lib/list-params";

vi.mock("@/db", async () => ({ db: await (await import("@/test/pg")).testDb() }));
let current: Session;
vi.mock("@/lib/auth", () => ({ requireSession: async () => current, requirePermission: async () => current, passwordProblem: () => null }));
const login = vi.hoisted(() => ({ createLogin: vi.fn(async () => ({ ok: true, id: "11111111-1111-4111-8111-111111111111" })), updateLogin: vi.fn(async () => null), deleteLogin: vi.fn(async () => {}) }));
vi.mock("@/lib/supabase", () => login);
vi.mock("@/server/email", () => ({ emailConfigured: () => true }));
const mail = vi.hoisted(() => ({ sendCredentials: vi.fn(async () => ({ ok: true })) }));
vi.mock("@/server/credentials-email", () => mail);
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("next/navigation", () => ({ redirect: (url: string) => { throw Object.assign(new Error("redirect"), { url }); } }));

let a: typeof import("@/app/(app)/settings/actions");
let roleIds: Record<"super" | "admin" | "counsellor", number>;
const uid: Record<string, number> = {};
const as = (name: string, level: number) => ({ user: { id: uid[name]!, level }, can: () => true }) as unknown as Session;
const form = (o: Record<string, string>) => { const f = new FormData(); for (const [k, v] of Object.entries(o)) f.set(k, v); return f; };
const active = async (name: string) => (await db.select().from(s.users).where(eq(s.users.id, uid[name]!)))[0]!.active;

beforeAll(async () => {
  a = await import("@/app/(app)/settings/actions");
  const [sup, adm, cou] = await db.insert(s.roles).values([
    { name: "Super Admin", permissionType: "all", level: SUPER_LEVEL },
    { name: "Administrator", permissionType: "all", level: ADMIN_LEVEL },
    { name: "Counsellor", permissionType: "custom", permissions: ["leads.manage"], viewScope: "own", level: COUNSELLOR_LEVEL },
  ]).returning();
  roleIds = { super: sup!.id, admin: adm!.id, counsellor: cou!.id };
  const rows = await db.insert(s.users).values([
    { name: "Sue", email: "sue@x.test", roleId: sup!.id },
    { name: "Adam", email: "adam@x.test", roleId: adm!.id },
    { name: "Cora", email: "cora@x.test", roleId: cou!.id, authId: "22222222-2222-4222-8222-222222222222" },
    { name: "Carl", email: "carl@x.test", roleId: cou!.id },
  ]).returning();
  for (const r of rows) uid[r.name] = r.id;
});
beforeEach(async () => {
  vi.clearAllMocks();
  await db.update(s.users).set({ active: true });
});

/** Runs saveUserAction; "saved" when it reached its redirect, else the form state. */
async function save(who: Session, id: number | null, o: Record<string, string>) {
  current = who;
  try { return await a.saveUserAction(id, null as never, form({ name: "Nina", email: "nina@x.test", password: "Passw0rd-long", ...o })); } catch (e) { if ((e as { url?: string }).url) return "saved"; throw e; }
}

describe("saveUserAction: user hierarchy", () => {
  it("an Administrator can't give a role above their own, or create a Super Admin", async () => {
    const r = await save(as("Adam", ADMIN_LEVEL), null, { role_id: String(roleIds.super) });
    expect(r).toMatchObject({ error: expect.stringContaining("ranks above your own") });
    expect(login.createLogin).not.toHaveBeenCalled();
  });
  it("an Administrator can't edit the Super Admin", async () => {
    const r = await save(as("Adam", ADMIN_LEVEL), uid.Sue!, { email: "sue@x.test", role_id: String(roleIds.counsellor) });
    expect(r).toMatchObject({ error: expect.stringContaining("ranks above you") });
    expect(login.updateLogin).not.toHaveBeenCalled();
  });
  it("there is only one Super Admin, and the Super Admin can't be moved down", async () => {
    expect(await save(as("Sue", SUPER_LEVEL), uid.Cora!, { email: "cora@x.test", role_id: String(roleIds.super) })).toMatchObject({ error: "There is only one Super Admin." });
    expect(await save(as("Sue", SUPER_LEVEL), uid.Sue!, { email: "sue@x.test", role_id: String(roleIds.admin) })).toMatchObject({ error: expect.stringContaining("can't be moved") });
  });
  it("an Administrator can create a Counsellor", async () => {
    expect(await save(as("Adam", ADMIN_LEVEL), null, { role_id: String(roleIds.counsellor) })).toBe("saved");
    expect(login.createLogin).toHaveBeenCalledOnce();
    expect(mail.sendCredentials).toHaveBeenCalledOnce();
  });
  it("the only active administrator can't be turned into a Counsellor", async () => {
    await db.update(s.users).set({ active: false }).where(eq(s.users.id, uid.Sue!));
    await db.update(s.users).set({ authId: crypto.randomUUID() }).where(eq(s.users.id, uid.Adam!)); // so the save only updates the login
    expect(await save(as("Adam", ADMIN_LEVEL), uid.Adam!, { email: "adam@x.test", role_id: String(roleIds.counsellor) })).toMatchObject({ error: expect.stringContaining("only active administrator") });
  });
});

describe("setUserActiveAction", () => {
  it("can't change someone who ranks above, or switch off your own sign-in", async () => {
    current = as("Adam", ADMIN_LEVEL);
    expect(await a.setUserActiveAction(uid.Sue!, false)).toMatchObject({ ok: false, error: expect.stringContaining("ranks above you") });
    expect(await a.setUserActiveAction(uid.Adam!, false)).toMatchObject({ ok: false, error: expect.stringContaining("own sign-in") });
    expect(await active("Sue")).toBe(true);
    expect(await active("Adam")).toBe(true);
  });
  it("can't switch off the last active administrator", async () => {
    await db.update(s.users).set({ active: false }).where(eq(s.users.id, uid.Sue!));
    current = as("Sue", SUPER_LEVEL); // the session still works; only the database row is off
    expect(await a.setUserActiveAction(uid.Adam!, false)).toMatchObject({ ok: false, error: expect.stringContaining("only active administrator") });
    expect(await active("Adam")).toBe(true);
  });
  it("switches a Counsellor off and signs them out", async () => {
    await db.insert(s.sessions).values({ id: "tok", userId: uid.Carl!, expiresAt: new Date(Date.now() + 3600_000) });
    current = as("Adam", ADMIN_LEVEL);
    expect(await a.setUserActiveAction(uid.Carl!, false)).toEqual({ ok: true, count: 1 });
    expect(await active("Carl")).toBe(false);
    expect(await db.select().from(s.sessions).where(eq(s.sessions.userId, uid.Carl!))).toHaveLength(0);
  });
});

describe("bulkDeleteUsersAction", () => {
  it("refuses your own account, anyone above you, and leaving no active administrator", async () => {
    current = as("Adam", ADMIN_LEVEL);
    expect(await a.bulkDeleteUsersAction([uid.Adam!, uid.Carl!])).toMatchObject({ ok: false, error: expect.stringContaining("own account") });
    expect(await a.bulkDeleteUsersAction([uid.Sue!])).toMatchObject({ ok: false, error: expect.stringContaining("ranks above you") });
    await db.update(s.users).set({ active: false }).where(eq(s.users.id, uid.Sue!));
    current = as("Sue", SUPER_LEVEL); // the session still works; only the database row is off
    expect(await a.bulkDeleteUsersAction([uid.Adam!])).toMatchObject({ ok: false, error: expect.stringContaining("no active administrator") });
    expect(await db.select().from(s.users).where(eq(s.users.id, uid.Adam!))).toHaveLength(1);
  });
  it("deletes a Counsellor and their Supabase login", async () => {
    current = as("Adam", ADMIN_LEVEL);
    expect(await a.bulkDeleteUsersAction([uid.Cora!])).toEqual({ ok: true, count: 1 });
    expect(login.deleteLogin).toHaveBeenCalledWith("22222222-2222-4222-8222-222222222222");
  });
});

describe("bulkSendLoginDetailsAction", () => {
  it("handles SEND_BATCH users per call and reports the rest, and who failed", async () => {
    const role = roleIds.counsellor;
    const many = await db.insert(s.users).values(Array.from({ length: SEND_BATCH + 5 }, (_, i) => ({ name: `U${i}`, email: `u${i}@x.test`, roleId: role, authId: crypto.randomUUID() }))).returning();
    const ids = many.map((u) => u.id);
    // The first user's email fails; the rest go through.
    mail.sendCredentials.mockResolvedValueOnce({ ok: false, error: "bounced" } as never);
    current = as("Adam", ADMIN_LEVEL);
    const r = await a.bulkSendLoginDetailsAction(ids);
    expect(login.updateLogin).toHaveBeenCalledTimes(SEND_BATCH);
    expect(r).toMatchObject({ ok: true, count: SEND_BATCH - 1, remaining: 5 });
    expect(r.done).toEqual(ids.slice(1, SEND_BATCH));
    expect(r.failed).toEqual([{ id: ids[0], reason: expect.stringContaining("bounced") }]);
    // The leftovers go in the next call.
    const r2 = await a.bulkSendLoginDetailsAction(ids.slice(SEND_BATCH));
    expect(r2).toMatchObject({ ok: true, count: 5, remaining: 0, failed: [] });
  });
  it("refuses yourself and people above you before changing any password", async () => {
    current = as("Adam", ADMIN_LEVEL);
    expect(await a.bulkSendLoginDetailsAction([uid.Adam!])).toMatchObject({ ok: false });
    expect(await a.bulkSendLoginDetailsAction([uid.Sue!])).toMatchObject({ ok: false, error: expect.stringContaining("ranks above you") });
    expect(login.updateLogin).not.toHaveBeenCalled();
  });
});

describe("a password someone else set must be replaced at first sign-in", () => {
  const flagOf = async (id: number) => (await db.select().from(s.users).where(eq(s.users.id, id)))[0]!.mustChangePassword;
  it("a new user, a reset by an administrator and 'Send login details' all set it; setting your own password does not", async () => {
    login.createLogin.mockResolvedValueOnce({ ok: true, id: crypto.randomUUID() }); // the shared mock's id is already taken
    expect(await save(as("Adam", ADMIN_LEVEL), null, { email: "fresh@x.test", role_id: String(roleIds.counsellor) })).toBe("saved");
    expect((await db.select().from(s.users).where(eq(s.users.email, "fresh@x.test")))[0]!.mustChangePassword).toBe(true);

    const [pat] = await db.insert(s.users).values({ name: "Pat", email: "pat@x.test", roleId: roleIds.counsellor, authId: crypto.randomUUID() }).returning();
    expect(await flagOf(pat!.id)).toBe(false);
    expect(await save(as("Adam", ADMIN_LEVEL), pat!.id, { email: "pat@x.test", role_id: String(roleIds.counsellor) })).toBe("saved");
    expect(await flagOf(pat!.id)).toBe(true);

    await db.update(s.users).set({ authId: crypto.randomUUID() }).where(eq(s.users.id, uid.Adam!)); // so the save only updates the login
    expect(await save(as("Adam", ADMIN_LEVEL), uid.Adam!, { email: "adam@x.test", role_id: String(roleIds.admin) })).toBe("saved");
    expect(await flagOf(uid.Adam!)).toBe(false);

    await db.update(s.users).set({ mustChangePassword: false }).where(eq(s.users.id, pat!.id));
    current = as("Adam", ADMIN_LEVEL);
    expect(await a.bulkSendLoginDetailsAction([pat!.id])).toMatchObject({ ok: true });
    expect(await flagOf(pat!.id)).toBe(true);
  });
});
