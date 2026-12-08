import { beforeEach, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import * as s from "@/db/schema";

vi.mock("@/db", async () => ({ db: await (await import("@/test/pg")).testDb() }));
let ip = "1.1.1.1";
vi.mock("next/headers", () => ({
  headers: async () => new Headers({ "x-forwarded-for": ip }),
  cookies: async () => ({ get: () => undefined, set: () => {}, delete: () => {} }),
}));
vi.mock("next/navigation", () => ({ redirect: () => {} }));
// Supabase says the password is right only when it is "Right-Pass1".
const A1 = "11111111-1111-4111-8111-111111111111", A2 = "22222222-2222-4222-8222-222222222222";
let authId = A1;
const signIn = vi.fn(async ({ password }: { password: string }) => (password === "Right-Pass1" ? { data: { user: { id: authId } }, error: null } : { data: { user: null }, error: { message: "bad" } }));
vi.mock("./supabase", () => ({ supabaseAnon: () => ({ auth: { signInWithPassword: signIn } }) }));

import { attemptLogin } from "./auth";

const attempts = async (key: string) => (await db.select().from(s.loginAttempts).where(eq(s.loginAttempts.key, key))).length;

beforeEach(async () => {
  signIn.mockClear();
  authId = A1;
  await db.delete(s.loginAttempts);
  await db.delete(s.sessions);
  await db.delete(s.users);
  await db.delete(s.roles);
  const [role] = await db.insert(s.roles).values({ name: "R" }).returning();
  await db.insert(s.users).values({ name: "Asha", email: "asha@x.test", roleId: role!.id, authId: A1, active: true });
});

describe("attemptLogin lock-out", () => {
  it("refuses the 6th try without asking Supabase, even with the right password, and the refusal isn't counted", async () => {
    ip = "2.2.2.2";
    for (let i = 0; i < 5; i++) expect(await attemptLogin("asha@x.test", "wrong")).toEqual({ ok: false, error: "Wrong email or password." });
    signIn.mockClear();
    const locked = await attemptLogin("asha@x.test", "Right-Pass1");
    expect(locked).toMatchObject({ ok: false, error: expect.stringContaining("Too many attempts") });
    expect(signIn).not.toHaveBeenCalled();
    expect(await attempts("asha@x.test|2.2.2.2")).toBe(5);
  });

  it("the email is matched without case, so changing the case doesn't dodge the lock", async () => {
    ip = "3.3.3.3";
    for (let i = 0; i < 5; i++) await attemptLogin(i % 2 ? "ASHA@x.test" : "asha@x.test", "wrong");
    expect(await attemptLogin("Asha@X.test", "Right-Pass1")).toMatchObject({ ok: false, error: expect.stringContaining("Too many") });
  });

  it("a different address is not locked, and a good login clears this person's failures and signs in", async () => {
    ip = "4.4.4.4";
    for (let i = 0; i < 3; i++) await attemptLogin("asha@x.test", "wrong");
    expect(await attemptLogin("asha@x.test", "Right-Pass1")).toEqual({ ok: true });
    expect(await attempts("asha@x.test|4.4.4.4")).toBe(0);
    expect(await db.select().from(s.sessions)).toHaveLength(1);
  });

  it("an unknown email still asks Supabase and gets the same answer as a wrong password", async () => {
    ip = "5.5.5.5";
    expect(await attemptLogin("nobody@x.test", "Right-Pass1")).toEqual({ ok: false, error: "Wrong email or password." });
    expect(signIn).toHaveBeenCalledOnce();
  });

  it("a switched-off user, or a login that belongs to someone else in Supabase, is refused", async () => {
    ip = "6.6.6.6";
    authId = A2;
    expect(await attemptLogin("asha@x.test", "Right-Pass1")).toMatchObject({ ok: false, error: "Wrong email or password." });
    authId = A1;
    await db.update(s.users).set({ active: false });
    expect(await attemptLogin("asha@x.test", "Right-Pass1")).toMatchObject({ ok: false, error: "Wrong email or password." });
    expect(await db.select().from(s.sessions)).toHaveLength(0);
  });
});
