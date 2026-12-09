import { beforeAll, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import * as s from "@/db/schema";

vi.mock("@/db", async () => ({ db: await (await import("@/test/pg")).testDb() }));
const auth = vi.hoisted(() => ({ session: null as unknown, temp: "Temp-Passw0rd" }));
vi.mock("@/lib/auth", () => ({
  getPendingSession: async () => auth.session,
  passwordProblem: (p: string) => (p.length < 10 ? "Use at least 10 characters." : null),
  verifyPassword: async (_id: number, p: string) => p === auth.temp,
}));
const login = vi.hoisted(() => ({ updateLogin: vi.fn(async () => null) }));
vi.mock("@/lib/supabase", () => ({ ...login, supabaseAdmin: () => ({}), supabaseAnon: () => ({}) }));
vi.mock("@/lib/reset-token", () => ({ fromEmailLink: () => true }));
vi.mock("@/lib/site-url", () => ({ siteUrl: async () => "https://x.test" }));
vi.mock("next/navigation", () => ({ redirect: (url: string) => { throw Object.assign(new Error("redirect"), { url }); } }));

let first: typeof import("@/app/(auth)/actions").firstPasswordAction, uid: number;
const form = (o: Record<string, string>) => { const f = new FormData(); for (const [k, v] of Object.entries(o)) f.set(k, v); return f; };
const flag = async () => (await db.select().from(s.users).where(eq(s.users.id, uid)))[0]!.mustChangePassword;

beforeAll(async () => {
  ({ firstPasswordAction: first } = await import("@/app/(auth)/actions"));
  const [role] = await db.insert(s.roles).values({ name: "Counsellor", level: 3 }).returning();
  const [u] = await db.insert(s.users).values({ name: "New", email: "new@x.test", roleId: role!.id, authId: crypto.randomUUID(), mustChangePassword: true }).returning();
  uid = u!.id;
  auth.session = { user: { id: uid, mustChangePassword: true } };
});

describe("firstPasswordAction", () => {
  it("refuses a wrong temporary password, a repeat of it, and a mismatch; nothing changes", async () => {
    const bad = (o: Record<string, string>) => first({}, form({ current: auth.temp, password: "Brand-New-Pass1", confirm: "Brand-New-Pass1", ...o }));
    expect((await bad({ current: "nope" })).fieldErrors?.current).toBeTruthy();
    expect((await bad({ password: auth.temp, confirm: auth.temp })).fieldErrors?.password).toBeTruthy();
    expect((await bad({ confirm: "different" })).fieldErrors?.confirm).toBeTruthy();
    expect(login.updateLogin).not.toHaveBeenCalled();
    expect(await flag()).toBe(true);
  });
  it("sets the chosen password, clears the flag and goes to the dashboard", async () => {
    await expect(first({}, form({ current: auth.temp, password: "Brand-New-Pass1", confirm: "Brand-New-Pass1" }))).rejects.toMatchObject({ url: "/dashboard" });
    expect(login.updateLogin).toHaveBeenCalledWith(expect.any(String), { password: "Brand-New-Pass1" });
    expect(await flag()).toBe(false);
  });
});
