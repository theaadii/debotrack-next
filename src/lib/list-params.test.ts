import { describe, expect, it } from "vitest";
import { bulkIds, patchId } from "./list-params";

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
