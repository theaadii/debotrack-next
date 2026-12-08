import { describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const destroy = vi.hoisted(() => vi.fn(async () => {}));
vi.mock("@/lib/auth", () => ({ destroySession: destroy }));

import { POST } from "@/app/logout/route";

const post = (origin?: string) => POST(new NextRequest("https://track.test/logout", { method: "POST", headers: { host: "track.test", ...(origin ? { origin } : {}) } }));

describe("POST /logout origin check", () => {
  it("signs out from the same origin, or with no Origin header", async () => {
    expect((await post("https://track.test")).status).toBe(303);
    expect((await post()).status).toBe(303);
    expect(destroy).toHaveBeenCalledTimes(2);
  });
  it("answers 403 (not a crash) to another site and to Origin: null", async () => {
    destroy.mockClear();
    expect((await post("https://evil.test")).status).toBe(403);
    expect((await post("null")).status).toBe(403);
    expect(destroy).not.toHaveBeenCalled();
  });
});
