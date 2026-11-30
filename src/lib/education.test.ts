import { describe, expect, it } from "vitest";
import { DEFAULT_DEGREES as DEGREES, DEFAULT_BRANCHES as BRANCHES, fromList, listKey, listOptions } from "./education";

describe("education lists", () => {
  it("writes a typed value the list's way and keeps unknown values", () => {
    expect(fromList(DEGREES, "b. e")).toBe("BE");
    expect(fromList(DEGREES, "mca")).toBe("MCA");
    expect(fromList(BRANCHES, "  ")).toBeNull();
    expect(fromList(BRANCHES, "Marine")).toBe("Marine");
  });
  it("offers a saved value that isn't in the list", () => {
    expect(listOptions(DEGREES, "Old degree")[0]).toEqual({ value: "Old degree", label: "Old degree" });
    expect(listOptions(DEGREES, "BCA").length).toBe(DEGREES.length);
  });
  it("treats spellings of one entry as the same (no duplicates in Settings)", () => {
    expect(listKey("B.E.")).toBe(listKey("BE"));
  });
});
