import { describe, expect, it } from "vitest";
import { cycleStart, handEditedYear, nextYear, rolloverCycle } from "./year-rollover";
import { GRADUATE } from "./year";

describe("year roll-over window", () => {
  const at = (iso: string) => rolloverCycle(new Date(iso));
  it("is open from 15 June to 31 July (IST) and shut otherwise", () => {
    expect(at("2026-06-14T10:00:00+05:30")).toBeNull();
    expect(at("2026-06-14T23:59:00+05:30")).toBeNull();
    expect(at("2026-06-15T00:00:00+05:30")).toBe(2026);
    expect(at("2026-07-31T23:59:00+05:30")).toBe(2026);
    expect(at("2026-08-01T00:00:00+05:30")).toBeNull();
    expect(at("2026-12-07T10:00:00+05:30")).toBeNull();
    expect(at("2027-01-10T10:00:00+05:30")).toBeNull();
  });
  it("uses the Indian date, not UTC", () => {
    expect(at("2026-06-14T19:00:00Z")).toBe(2026); // 00:30 on 15 June in India
  });
  it("opens at midnight IST on 15 June", () => {
    expect(cycleStart(2026).toISOString()).toBe("2026-06-14T18:30:00.000Z");
  });
});

describe("handEditedYear", () => {
  it("marks the student handled inside the window only", () => {
    expect(handEditedYear(new Date("2026-07-10T10:00:00+05:30"))).toEqual({ yearRolledIn: 2026 });
    expect(handEditedYear(new Date("2026-12-07T10:00:00+05:30"))).toEqual({});
  });
});

describe("nextYear", () => {
  it("moves up one year, then finishes as Graduate", () => {
    expect([1, 2, 3].map(nextYear)).toEqual([2, 3, 4]);
    expect(nextYear(4)).toBe(GRADUATE);
    expect(nextYear(5)).toBe(GRADUATE);
  });
});
