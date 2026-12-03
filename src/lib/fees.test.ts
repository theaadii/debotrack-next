import { describe, expect, it } from "vitest";
import { computeFinalFee, courseFeeFor, discountProblem } from "./fees";

describe("courseFeeFor", () => {
  it("keeps the saved fee on the same batch, and takes the batch's otherwise", () => {
    expect(courseFeeFor({ batchId: 1, courseFee: 900 }, 1, 2000)).toBe(900);
    expect(courseFeeFor({ batchId: 1, courseFee: 900 }, 2, 2000)).toBe(2000);
    expect(courseFeeFor({ batchId: 1, courseFee: null }, 1, 2000)).toBe(2000);
    expect(courseFeeFor({ batchId: null, courseFee: 900 }, null, null)).toBe(900);
    expect(courseFeeFor(undefined, null, null)).toBeNull();
  });
});
import { keysFor, phoneKey, splitList } from "./phone";

describe("computeFinalFee", () => {
  it("returns the course fee when there is no discount", () => {
    expect(computeFinalFee(50000, null, null)).toBe(50000);
    expect(computeFinalFee(50000, "percent", 0)).toBe(50000);
  });
  it("applies a percentage discount", () => {
    expect(computeFinalFee(50000, "percent", 10)).toBe(45000);
    expect(computeFinalFee(33333, "percent", 15)).toBe(28333); // whole rupees
    expect(computeFinalFee(1001, "percent", 2.5)).toBe(976);
    expect(computeFinalFee(9999, "percent", 12.5)).toBe(8749);
  });
  it("applies a fixed discount and never goes below zero", () => {
    expect(computeFinalFee(50000, "fixed", 5000)).toBe(45000);
    expect(computeFinalFee(1000, "fixed", 5000)).toBe(0);
  });
  it("caps a percentage at 100", () => {
    expect(computeFinalFee(1000, "percent", 250)).toBe(0);
  });
  it("is null without a course fee", () => {
    expect(computeFinalFee(null, "percent", 10)).toBeNull();
  });
});

describe("discountProblem", () => {
  it("allows 0 up to the whole fee", () => {
    expect(discountProblem("percent", 100, 5000)).toBeNull();
    expect(discountProblem("fixed", 5000, 5000)).toBeNull();
    expect(discountProblem(null, null, 5000)).toBeNull();
  });
  it("refuses anything outside that", () => {
    expect(discountProblem("percent", 101, 5000)?.field).toBe("discount_value");
    expect(discountProblem("fixed", 5001, 5000)?.field).toBe("discount_value");
    expect(discountProblem("fixed", -1, 5000)?.field).toBe("discount_value");
    expect(discountProblem(null, 10, 5000)?.field).toBe("discount_type");
    expect(discountProblem("ratio", 10, 5000)?.field).toBe("discount_type");
  });
});

describe("phone matching", () => {
  it("matches the same number written differently", () => {
    expect(phoneKey("+91 98765-43210")).toBe("9876543210");
    expect(phoneKey("9876543210")).toBe("9876543210");
    expect(phoneKey("12")).toBeNull();
  });
  it("splits lists and builds keys", () => {
    expect(splitList("98765 43210, 90000 00001; ")).toEqual(["98765 43210", "90000 00001"]);
    expect(keysFor(["+91 98765 43210"], ["A@B.com", "x"])).toEqual({ phoneKeys: ["9876543210"], emailKeys: ["a@b.com"] });
  });
});

import { addedContacts, phoneSearch } from "./phone";
describe("phone search and newly typed contacts", () => {
  it("looks up phones only for phone-shaped text", () => {
    expect(phoneSearch("+91 98765-43210")).toBe("9876543210");
    expect(phoneSearch("batch 2025")).toBeNull();
    expect(phoneSearch("12")).toBeNull();
  });
  it("reports only what the record doesn't have yet, however it is written", () => {
    expect(addedContacts(["+91 98765 43210", "90000 00001"], ["A@b.com", "new@b.com"], { phones: ["9876543210"], emails: ["a@b.com"] })).toEqual({ phones: ["90000 00001"], emails: ["new@b.com"] });
  });
});

import { parseYear } from "./year";
describe("parseYear", () => {
  it("understands the usual ways of writing a year", () => {
    expect(parseYear("3")).toBe(3);
    expect(parseYear("2nd Year")).toBe(2);
    expect(parseYear("Third")).toBe(3);
    expect(parseYear("IV")).toBe(4);
    expect(parseYear("final year")).toBe(4);
  });
  it("turns a semester into its year", () => {
    expect(parseYear("Semester 3")).toBe(2);
    expect(parseYear("5th Sem")).toBe(3);
    expect(parseYear("TE - Sem 5")).toBe(3);
    expect(parseYear("Post Graduate 1st year")).toBe(1);
    expect(parseYear("Post Graduate")).toBe(6);
  });
  it("prefers a written year over the semester beside it", () => {
    for (const [text, year] of [["3rd Year 5th Sem", 3], ["B.Tech 4th Year (Sem 7)", 4], ["2nd Year - Sem 4", 2], ["3rd year, 2nd semester", 3], ["Year 3 Sem 5", 3], ["Sem 5 Year 3", 3], ["Third year 5th sem", 3], ["TE Sem VI", 3]] as const) expect(parseYear(text), text).toBe(year);
  });
  it("reads roman semesters, and a graduate who mentions something else", () => {
    expect(parseYear("V Sem")).toBe(3);
    expect(parseYear("III Sem")).toBe(2);
    expect(parseYear("Sem VI")).toBe(3);
    expect(parseYear("Graduated (not placed)")).toBe(6);
    expect(parseYear("not yet graduated")).toBeNull();
    expect(parseYear("expected to pass out 2027")).toBeNull();
    expect(parseYear("Passed out expected 2027")).toBeNull();
    expect(parseYear("Fifth Semester")).toBe(3);
    expect(parseYear("Third Semester")).toBe(2);
    expect(parseYear("TE second sem")).toBe(3);
  });
  it("rejects nonsense", () => {
    expect(parseYear("")).toBeNull();
    expect(parseYear("99")).toBeNull();
    expect(parseYear("not completed")).toBeNull();
    expect(parseYear("Will graduate 2027")).toBeNull();
    expect(parseYear("abc")).toBeNull();
  });
});

import { mapHeaders, safeCell, unsafeCell } from "./csv-schema";
describe("spreadsheet columns", () => {
  it("recognises headers by label or alias, in any order", () => {
    expect(mapHeaders(["Student Name", "Mobile No", "E-mail", "Branch", "Whatever"])).toEqual(["name", "phone", "email", "branch", null]);
    expect(mapHeaders(["Learner Name", "Phone", "School / College / Company"])).toEqual(["name", "phone", "college"]);
  });
  it("prefers the exact column title over a looser one", () => {
    expect(mapHeaders(["Contact", "Phone"])).toEqual([null, "phone"]);
    expect(mapHeaders(["Name of Student", "Student Mobile", "College Name"])).toEqual(["name", "phone", "college"]);
  });
  it("uses a header only once", () => {
    expect(mapHeaders(["Phone", "Mobile"])).toEqual(["phone", null]);
  });
  it("defuses formulas but keeps phone numbers", () => {
    expect(safeCell("=SUM(A1)")).toBe("'=SUM(A1)");
    expect(safeCell("+cmd|' /C calc'!A0")).toBe("'+cmd|' /C calc'!A0");
    expect(safeCell("+91 98765 43210")).toBe("+91 98765 43210");
    expect(safeCell("+919876543210, +91 90000 00001")).toBe("+919876543210, +91 90000 00001");
    expect(safeCell("-500")).toBe("-500");
    expect(safeCell('+1+HYPERLINK("http://x","c")')).toBe('\'+1+HYPERLINK("http://x","c")');
    expect(safeCell("-2+3+cmd|' /C calc'!A0")).toBe("'-2+3+cmd|' /C calc'!A0");
    expect(unsafeCell("'=SUM(A1)")).toBe("=SUM(A1)");
  });
});
