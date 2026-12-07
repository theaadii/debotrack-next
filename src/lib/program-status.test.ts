import { describe, expect, it } from "vitest";
import { batchIsOpen, isProgramStatus } from "./program-status";

describe("program status", () => {
  it("accepts only the three statuses", () => {
    expect(["active", "completed", "inactive"].every(isProgramStatus)).toBe(true);
    expect([isProgramStatus("closed"), isProgramStatus(""), isProgramStatus(null), isProgramStatus(["active"])]).toEqual([false, false, false, false]);
  });
  it("a batch is open exactly when its program is active", () => {
    expect(batchIsOpen("active")).toBe(true);
    expect(batchIsOpen("completed")).toBe(false);
    expect(batchIsOpen("inactive")).toBe(false);
  });
});
