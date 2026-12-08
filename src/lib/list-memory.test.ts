import { describe, expect, it } from "vitest";
import { listHref, listQuery } from "./list-memory";

describe("listQuery", () => {
  it("keeps filters, sort, page and view; drops one-visit parameters", () => {
    expect(listQuery("stage=3&sort=name&page=2&view=board&saved=updated&select=1")).toBe("stage=3&sort=name&page=2&view=board");
    expect(listQuery("saved=deleted")).toBe("");
  });
});

describe("listHref", () => {
  it("returns the list with its remembered query", () => {
    expect(listHref("/leads", "stage=3&q=a+b")).toBe("/leads?stage=3&q=a+b");
  });
  it("is the plain path when nothing is remembered", () => {
    expect(listHref("/leads", null)).toBe("/leads");
    expect(listHref("/leads", "")).toBe("/leads");
    expect(listHref("/leads", "saved=1")).toBe("/leads");
  });
  it("leaves anything that is not a remembered list alone", () => {
    expect(listHref("/leads/5", "stage=3")).toBe("/leads/5");
    expect(listHref("/dashboard", "x=1")).toBe("/dashboard");
    expect(listHref("//evil.com", "x=1")).toBe("//evil.com");
  });
  it("never lets a tampered stored value leave the list path", () => {
    for (const bad of ["//evil.com", "/\\evil.com", "https://evil.com", "x=1#//evil.com", "?x=1", "../admin"]) {
      const to = listHref("/leads", bad);
      expect(to.startsWith("/leads?") || to === "/leads").toBe(true);
      expect(to).not.toContain("#");
      expect(new URL(to, "https://app.test").origin).toBe("https://app.test");
      expect(new URL(to, "https://app.test").pathname).toBe("/leads");
    }
  });
});
