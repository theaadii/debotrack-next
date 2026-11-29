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
// Flash renders nothing, so React only needs a container it can attach listeners to.
const noop = { addEventListener() {}, removeEventListener() {} };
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

test("one error flash shows one toast under StrictMode", async () => {
  nav.search = "error=Nope";
  await act(async () => createRoot(container()).render(createElement(StrictMode, null, createElement(Flash))));
  expect(shown(toast.error)).toBe(1);
});
