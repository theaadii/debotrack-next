import { describe, expect, it } from "vitest";
import { formatDate, formatDateTime, parseDay } from "./utils";

describe("dates", () => {
  it("shows dd-mm-yyyy in IST", () => {
    expect(formatDate("2026-11-29")).toBe("29-11-2026");
    expect(formatDate(new Date("2026-11-29T20:00:00Z"))).toBe("30-11-2026"); // 1:30 am IST next day
    expect(formatDate(null)).toBe("N/A");
    expect(formatDateTime(new Date("2026-11-29T14:13:00Z"))).toMatch(/^29-11-2026, 7:43 pm$/i);
  });
  it("reads dd-mm-yyyy and yyyy-mm-dd", () => {
    expect(parseDay("29-11-2026")).toBe("2026-11-29");
    expect(parseDay("1/2/2026")).toBe("2026-02-01");
    expect(parseDay("2026-11-29")).toBe("2026-11-29");
    expect(parseDay("31-02-2026")).toBeNull();
    expect(parseDay("tomorrow")).toBeNull();
    expect(parseDay("")).toBeNull();
  });
});

describe("experienceLabel", () => {
  it("names the range a stored lower bound belongs to", async () => {
    const { experienceLabel } = await import("./utils");
    expect(experienceLabel(0)).toBe("0-1 years of experience");
    expect(experienceLabel(2)).toBe("2-3 years of experience");
    expect(experienceLabel(6)).toBe("5+ years of experience");
    expect(experienceLabel(null)).toBeNull();
  });
});

describe("education lists", () => {
  it("writes a typed value the list's way and keeps unknown values", async () => {
    const { DEFAULT_BRANCHES: BRANCHES, DEFAULT_DEGREES: DEGREES, fromList, listOptions } = await import("./education");
    expect(fromList(DEGREES, "b. e")).toBe("BE");
    expect(fromList(DEGREES, "mca")).toBe("MCA");
    expect(fromList(BRANCHES, "  ")).toBeNull();
    expect(fromList(BRANCHES, "Marine")).toBe("Marine");
    expect(listOptions(DEGREES, "Old degree")[0]).toEqual({ value: "Old degree", label: "Old degree" });
    expect(listOptions(DEGREES, "BCA").length).toBe(DEGREES.length);
  });
});
