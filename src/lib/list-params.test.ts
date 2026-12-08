import { describe, expect, it } from "vitest";
import { bulkIds, nextRange, pageFrom, pageSizeFrom, patchId } from "./list-params";

describe("bulkIds (ids sent by select mode)", () => {
  it("ignores anything that isn't an array", () => {
    expect(bulkIds("1,2")).toEqual([]);
    expect(bulkIds(null)).toEqual([]);
  });
  it("keeps unique positive integers that fit the database", () => {
    expect(bulkIds([3, 3, 1, 0, -2, 1.5, "4", 2 ** 31, 2 ** 31 - 1])).toEqual([3, 1, 2 ** 31 - 1]);
  });
  it("caps at 500", () => expect(bulkIds(Array.from({ length: 600 }, (_, i) => i + 1))).toHaveLength(500));
});

describe("patchId (one bulk-edit field)", () => {
  it("undefined = leave unchanged", () => expect(patchId(undefined)).toBeUndefined());
  it('"" = clear', () => expect(patchId("")).toBeNull());
  it("digits = that id", () => expect(patchId("42")).toBe(42));
  it.each(["007", "-1", "1.5", "abc", "1234567890"])("%s is rejected", (v) => expect(patchId(v)).toBeNaN());
  it("a number instead of text is rejected", () => expect(patchId(42)).toBeNaN());
});

describe("pageSizeFrom (rows-per-page cookie)", () => {
  it.each([25, 50, 100])("keeps %i", (n) => expect(pageSizeFrom(String(n))).toBe(n));
  it.each([undefined, "", "20", "1000", "abc", "50.0"])("%s falls back to 25", (v) => expect(pageSizeFrom(v)).toBe(25));
});

describe("pageFrom (?page=)", () => {
  it("keeps a normal page", () => expect(pageFrom("3")).toBe(3));
  it.each([undefined, "0", "-2", "abc"])("%s is page 1", (v) => expect(pageFrom(v)).toBe(1));
  it("caps a huge number", () => expect(pageFrom("1e30")).toBe(10_000));
});

describe("nextRange (date-range picker clicks)", () => {
  it("first click starts a range", () => expect(nextRange("", "", "2026-03-10")).toEqual({ from: "2026-03-10", to: "" }));
  it("second click ends it", () => expect(nextRange("2026-03-10", "", "2026-03-20")).toEqual({ from: "2026-03-10", to: "2026-03-20" }));
  it("the same day twice is a one-day range", () => expect(nextRange("2026-03-10", "", "2026-03-10")).toEqual({ from: "2026-03-10", to: "2026-03-10" }));
  it("an earlier second click swaps the ends", () => expect(nextRange("2026-03-10", "", "2026-03-02")).toEqual({ from: "2026-03-02", to: "2026-03-10" }));
  it("a click after a full range starts over", () => expect(nextRange("2026-03-10", "2026-03-20", "2026-04-01")).toEqual({ from: "2026-04-01", to: "" }));
});
