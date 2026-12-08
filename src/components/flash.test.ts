import { createElement, StrictMode, act } from "react";
import { createRoot } from "react-dom/client";
import { beforeEach, expect, test, vi } from "vitest";

const nav = vi.hoisted(() => ({ search: "saved=updated", replace: vi.fn() }));
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));

vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(nav.search),
  usePathname: () => "/leads/1",
  useRouter: () => ({ replace: nav.replace }),
}));
vi.mock("sonner", () => ({ toast }));

const { Flash } = await import("./flash");

vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
// react-dom touches window.event and window.HTMLIFrameElement even when nothing is rendered.
vi.stubGlobal("window", { HTMLIFrameElement: class {} });
// Flash looks up a remembered list address when it strips the flash from a bare list URL.
vi.stubGlobal("sessionStorage", { getItem: () => null });
// Flash renders nothing, so React only needs a container it can attach listeners to.
const noop = { addEventListener() {}, removeEventListener() {} };
// A minimal document.cookie: setting "name=; Max-Age=0" clears it, like the browser.
const jar = vi.hoisted(() => ({ value: "" }));
vi.stubGlobal("document", {
  get cookie() { return jar.value; },
  set cookie(v: string) { jar.value = /Max-Age=0/.test(v) ? "" : v.split(";")[0]!; },
});
const container = () => ({ ...noop, nodeType: 1, nodeName: "DIV", tagName: "DIV", ownerDocument: noop }) as unknown as Element;

// Dev mode runs effects twice under StrictMode; count the toasts that would actually be on screen.
const shown = (spy: ReturnType<typeof vi.fn>) => new Set(spy.mock.calls.map(([msg, opts]) => (opts as { id?: string } | undefined)?.id ?? Symbol(msg))).size;

beforeEach(() => vi.clearAllMocks());

test("one saved flash shows one toast under StrictMode", async () => {
  nav.search = "saved=updated";
  await act(async () => createRoot(container()).render(createElement(StrictMode, null, createElement(Flash))));
  expect(toast.success.mock.calls[0]?.[0]).toBe("Saved.");
  expect(shown(toast.success)).toBe(1);
});

test("one error flash shows the action's text once under StrictMode", async () => {
  nav.search = "error=1";
  jar.value = `flash_error=${encodeURIComponent("Nope")}`;
  await act(async () => createRoot(container()).render(createElement(StrictMode, null, createElement(Flash))));
  expect(toast.error.mock.calls[0]?.[0]).toBe("Nope");
  expect(shown(toast.error)).toBe(1);
  expect(jar.value).toBe("");
});

test("a crafted ?error= link without the cookie shows nothing", async () => {
  nav.search = "error=Your+account+is+locked,+call+this+number";
  jar.value = "";
  await act(async () => createRoot(container()).render(createElement(StrictMode, null, createElement(Flash))));
  expect(toast.error).not.toHaveBeenCalled();
  expect(toast.success).not.toHaveBeenCalled();
});
