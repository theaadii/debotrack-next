import ExcelJS from "exceljs";
import { describe, expect, it } from "vitest";
import { unzipsWithin } from "./zip-size";

async function workbook(cell: string) {
  const wb = new ExcelJS.Workbook();
  wb.addWorksheet("s").addRow([cell]);
  return Buffer.from(await wb.xlsx.writeBuffer());
}

describe("unzipsWithin", () => {
  it("passes an ordinary workbook and stops one that unpacks past the limit", async () => {
    expect(unzipsWithin(await workbook("hello"), 1_000_000)).toBe(true);
    // 5 MB of one letter packs into a few KB.
    const bomb = await workbook("x".repeat(5_000_000));
    expect(bomb.length).toBeLessThan(100_000);
    expect(unzipsWithin(bomb, 1_000_000)).toBe(false);
  });
  it("is not fooled by a harmless directory hidden in front of the real one", async () => {
    const bomb = await workbook("x".repeat(5_000_000));
    // The Excel reader treats leading bytes as junk and shifts every offset, so it never sees this one-byte decoy.
    const at = bomb.readUInt32LE(bomb.length - 6);
    const decoy = Buffer.alloc(at + 100);
    decoy.writeUInt32LE(0x04034b50, 0);
    decoy.writeUInt32LE(0x02014b50, at);
    decoy.writeUInt32LE(1, at + 20);
    expect(unzipsWithin(Buffer.concat([decoy, bomb]), 1_000_000)).toBe(false);
  });
  it("refuses what isn't a zip", () => {
    expect(unzipsWithin(Buffer.from("Name,Phone\n"), 1_000_000)).toBe(false);
    expect(unzipsWithin(Buffer.alloc(0), 1_000_000)).toBe(false);
  });
});
