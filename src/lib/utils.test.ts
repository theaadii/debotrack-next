import { describe, expect, it } from "vitest";
import { blankish, experienceLabel, formatDate, formatDateTime, parseDay, parseExperience, parseKind, placeholderName } from "./utils";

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
  it("names the range a stored lower bound belongs to", () => {
    expect(experienceLabel(0)).toBe("0-1 years of experience");
    expect(experienceLabel(2)).toBe("2-3 years of experience");
    expect(experienceLabel(6)).toBe("5+ years of experience");
    expect(experienceLabel(null)).toBeNull();
  });
});

describe("import cells", () => {
  it("reads Type the ways people write it", () => {
    expect(parseKind("Working professional")).toBe("professional");
    expect(parseKind("employee")).toBe("professional");
    expect(parseKind("Student")).toBe("student");
    expect(parseKind("fresher")).toBe("student");
    expect(parseKind("")).toBeNull();
    expect(parseKind("General")).toBeUndefined();
  });
  it("never makes a student or a job seeker a professional", () => {
    for (const s of ["Unemployed", "Not working", "Job seeker", "Student (part-time job)", "Looking for a job"]) expect(parseKind(s)).toBe("student");
  });
  it("puts Years of Experience in its range", () => {
    expect(parseExperience("0-1 years")).toBe(0);
    expect(parseExperience("1.5")).toBe(0);
    expect(parseExperience("2-3 years")).toBe(2);
    expect(parseExperience("3 yrs")).toBe(2);
    expect(parseExperience("5")).toBe(4);
    expect(parseExperience("5+ years")).toBe(6);
    expect(parseExperience("10")).toBe(6);
    expect(parseExperience("fresher")).toBe(0);
    expect(parseExperience("6 months")).toBe(0);
    expect(parseExperience("30 months")).toBe(2);
    expect(parseExperience("2026-03-02")).toBeNull();
    expect(parseExperience("lots")).toBeNull();
    expect(parseExperience("")).toBeNull();
  });
  it("treats placeholder cells as empty", () => {
    for (const s of ["null", "NULL", "None", "nil", "n.a.", "Not available", "—", "–", "#N/A", "?", ".", "NaN", "undefined", "None.", "not mentioned", "​"]) expect(blankish(s)).toBe("");
    for (const s of ["Nashik", "NAAC", "B.E.", "0"]) expect(blankish(s)).toBe(s);
  });
  it("spots placeholder names but keeps real ones", () => {
    for (const s of ["N/A", "-", "null"]) expect(placeholderName(s)).toBe(true);
    for (const s of ["Nil", "Asha", "Na Young"]) expect(placeholderName(s)).toBe(false);
  });
});
