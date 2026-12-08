import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { db } from "@/db";
import { serverNotice } from "@/db/schema";
import type { Session } from "@/lib/auth";

vi.mock("@/db", async () => ({ db: await (await import("@/test/pg")).testDb() }));
const auth = vi.hoisted(() => ({ allowed: true, session: null as unknown }));
vi.mock("@/lib/auth", () => ({
  requireSession: async () => auth.session,
  getSession: async () => auth.session,
  requirePermission: async (key: string) => {
    if (!auth.allowed) throw Object.assign(new Error("forbidden"), { key });
    return auth.session;
  },
  passwordProblem: () => null,
}));
vi.mock("@/lib/supabase", () => ({}));
vi.mock("@/server/email", () => ({ emailConfigured: () => true }));
vi.mock("@/server/credentials-email", () => ({}));
const cache = vi.hoisted(() => ({ revalidatePath: vi.fn() }));
vi.mock("next/cache", () => cache);
vi.mock("next/navigation", () => ({ redirect: (url: string) => { throw Object.assign(new Error("redirect"), { url }); } }));

const MIN = 60_000;
const T0 = Date.UTC(2026, 11, 8, 10, 0, 0);
const sessionWith = (...keys: string[]) => ({ user: { id: 1 }, can: (k: string) => keys.includes(k) }) as unknown as Session;
const form = (o: Record<string, string>) => { const f = new FormData(); for (const [k, v] of Object.entries(o)) f.set(k, v); return f; };
const rows = () => db.select().from(serverNotice);
async function run(fn: () => Promise<unknown>) {
  try { await fn(); } catch (e) { if ((e as { url?: string }).url) return (e as { url: string }).url; throw e; }
}

let clock = T0;
let notice: typeof import("@/server/notice");
let actions: typeof import("@/app/(app)/settings/actions");
let route: typeof import("@/app/api/notice/route");

beforeEach(async () => {
  clock = T0;
  vi.spyOn(Date, "now").mockImplementation(() => clock);
  notice ??= await import("@/server/notice");
  actions ??= await import("@/app/(app)/settings/actions");
  route ??= await import("@/app/api/notice/route");
  await db.delete(serverNotice);
  auth.allowed = true;
  auth.session = sessionWith("leads.export");
  cache.revalidatePath.mockClear();
});
afterEach(() => vi.restoreAllMocks());

describe("shutdown notice state", () => {
  it("is inactive until announced, then counts down, keeps showing for an hour after the time, then clears itself", async () => {
    expect(await notice.getNotice()).toMatchObject({ active: false, minutesLeft: null });

    await notice.announceNotice(10, "  Back at 9 am  ");
    expect(await notice.getNotice()).toMatchObject({ active: true, minutesLeft: 10, message: "Back at 9 am", at: new Date(T0 + 10 * MIN).toISOString() });

    clock = T0 + 9 * MIN + 1; // 9 min 0.001 s in: 1 min left, rounded up
    expect((await notice.getNotice()).minutesLeft).toBe(1);

    clock = T0 + 10 * MIN + 30 * MIN; // 30 min after the shutdown time: still shown, "very soon" (0 left)
    expect(await notice.getNotice()).toMatchObject({ active: true, minutesLeft: 0 });

    clock = T0 + 10 * MIN + 60 * MIN + 1; // more than an hour after: gone, and the row is deleted
    expect(await notice.getNotice()).toMatchObject({ active: false });
    expect(await rows()).toHaveLength(0);
  });

  it("announcing again replaces the notice (one row), and clearing removes it", async () => {
    await notice.announceNotice(10, "first");
    await notice.announceNotice(30, "");
    expect(await rows()).toHaveLength(1);
    expect(await notice.getNotice()).toMatchObject({ active: true, minutesLeft: 30, message: "" });
    await notice.clearNotice();
    expect(await notice.getNotice()).toMatchObject({ active: false });
  });

  it("caps the message at 300 characters", async () => {
    await notice.announceNotice(5, "x".repeat(500));
    expect((await notice.getNotice()).message).toHaveLength(300);
  });
});

describe("shutdown notice actions", () => {
  it("need notice.manage and write nothing without it", async () => {
    auth.allowed = false;
    await expect(actions.announceNoticeAction(form({ minutes: "10" }))).rejects.toThrow("forbidden");
    await expect(actions.clearNoticeAction()).rejects.toThrow("forbidden");
    expect(await rows()).toHaveLength(0);
  });

  it("clamp the minutes to 1..240 (10 when blank or not a number), then go back to the notice page", async () => {
    const minutes = async (m: string) => {
      const url = await run(() => actions.announceNoticeAction(form({ minutes: m })));
      expect(url).toBe("/settings/notice?saved=saved");
      return (await notice.getNotice()).minutesLeft;
    };
    expect(await minutes("0")).toBe(1);
    expect(await minutes("-5")).toBe(1);
    expect(await minutes("9999")).toBe(240);
    expect(await minutes("")).toBe(10);
    expect(await minutes("abc")).toBe(10);
    expect(await minutes("45")).toBe(45);
  });

  it("cancelling removes it and refreshes the notice page", async () => {
    await notice.announceNotice(10, "");
    await run(() => actions.clearNoticeAction());
    expect(await rows()).toHaveLength(0);
    expect(cache.revalidatePath).toHaveBeenCalledWith("/settings/notice");
  });
});

describe("GET /api/notice", () => {
  it("is 401 when signed out", async () => {
    auth.session = null;
    expect((await route.GET()).status).toBe(401);
  });

  it("reads the live state every time (never cached), so an announce and a cancel show on the next poll", async () => {
    const poll = async () => { const r = await route.GET(); return { cc: r.headers.get("Cache-Control"), body: await r.json() }; };
    expect((await poll()).body.active).toBe(false);
    await notice.announceNotice(10, "hi");
    const on = await poll();
    expect(on.cc).toBe("no-store");
    expect(on.body).toMatchObject({ active: true, minutesLeft: 10, message: "hi" });
    await notice.clearNotice();
    expect((await poll()).body.active).toBe(false);
  });

  it("offers only the downloads this person may use, and none when no notice is active", async () => {
    auth.session = sessionWith("leads.export", "connections.manage");
    expect((await (await route.GET()).json()).downloads).toEqual([]);
    await notice.announceNotice(10, "");
    const { downloads } = await (await route.GET()).json();
    expect(downloads.map((d: { href: string }) => d.href)).toEqual(["/api/export/leads?format=xlsx", "/api/export/connections"]);
    auth.session = sessionWith();
    expect((await (await route.GET()).json()).downloads).toEqual([]);
  });
});
