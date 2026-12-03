import "server-only";
import ExcelJS from "exceljs";
import Papa from "papaparse";
import { safeCell, unsafeCell } from "@/lib/csv-schema";
import { unzipsWithin } from "@/lib/zip-size";

// 4 MB, not 10: Vercel rejects any request body over 4.5 MB before it reaches the app.
export const MAX_BYTES = 4 * 1024 * 1024;
export const MAX_ROWS = 10_000;
// 10,000 rows of ordinary data open to well under this.
const MAX_UNPACKED_BYTES = 40 * 1024 * 1024;

/** A problem with the file or a row, worded for the person importing. Any other error stays out of the screen. */
export class ImportError extends Error {}

/** A percent-formatted Excel cell holds 0.1 for "10%": read it as it looks. */
const shownValue = (cell: ExcelJS.Cell): string => {
  const v = cell.value;
  const n = typeof v === "number" ? v : v && typeof v === "object" && "result" in v && typeof v.result === "number" ? v.result : null;
  return n !== null && cell.numFmt?.includes("%") ? `${Math.round(n * 1e6) / 1e4}%` : cellText(v);
};

const cellText = (v: ExcelJS.CellValue): string => {
  if (v === null || v === undefined) return "";
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  if (typeof v === "object") {
    if ("text" in v && typeof v.text === "string") return v.text; // hyperlink
    if ("richText" in v) return v.richText.map((r) => r.text).join("");
    if ("result" in v && v.result !== undefined) return cellText(v.result as ExcelJS.CellValue);
    return "";
  }
  return String(v);
};

/** An uploaded .csv or .xlsx as a grid of text (first row = headers). Throws an ImportError. */
export async function readSpreadsheet(file: File): Promise<string[][]> {
  if (file.size === 0) throw new ImportError("The file is empty.");
  if (file.size > MAX_BYTES) throw new ImportError("The file is larger than 4 MB. Split it into smaller files.");
  const name = file.name.toLowerCase();
  let grid: string[][];

  if (name.endsWith(".xlsx")) {
    const bytes = await file.arrayBuffer();
    if (!unzipsWithin(Buffer.from(bytes), MAX_UNPACKED_BYTES)) throw new ImportError("That isn't a readable Excel (.xlsx) file, or it is far too large once opened.");
    const wb = new ExcelJS.Workbook();
    try {
      await wb.xlsx.load(bytes as ExcelJS.Buffer);
    } catch {
      throw new ImportError("That doesn't look like a valid Excel (.xlsx) file.");
    }
    const sheet = wb.worksheets[0];
    if (!sheet) throw new ImportError("The workbook has no sheets.");
    grid = [];
    sheet.eachRow({ includeEmpty: false }, (row) => {
      const cells: string[] = [];
      for (let c = 1; c <= row.cellCount; c++) cells.push(shownValue(row.getCell(c)).trim());
      grid.push(cells);
    });
  } else if (name.endsWith(".csv") || name.endsWith(".txt")) {
    const text = (await file.text()).replace(/^﻿/, "");
    const parsed = Papa.parse<string[]>(text, { skipEmptyLines: "greedy" });
    // A stray quotation mark makes a CSV reader swallow the rows after it, so refuse such a file instead of importing half of it.
    const broken = parsed.errors.find((e) => e.type === "Quotes");
    if (broken) throw new ImportError(`Row ${(broken.row ?? 0) + 1} has a quotation mark that is never closed, so the rows after it can't be read. Fix that row in your file (put quotes around text that contains commas) and try again.`);
    grid = parsed.data.map((r) => r.map((c) => String(c ?? "").trim()));
  } else {
    throw new ImportError("Upload a .csv or .xlsx file.");
  }

  grid = grid.map((r) => r.map(unsafeCell));
  if (grid.length < 2) throw new ImportError("The file needs a header row and at least one data row.");
  if (grid.length - 1 > MAX_ROWS) throw new ImportError(`The file has more than ${MAX_ROWS} rows. Split it into smaller files.`);
  return grid;
}

export function toCsv(headers: string[], rows: (string | number | null | undefined)[][]): string {
  return "﻿" + Papa.unparse({ fields: headers, data: rows.map((r) => r.map(safeCell)) }, { newline: "\r\n" });
}

export async function toXlsx(sheetName: string, headers: string[], rows: (string | number | null | undefined)[][]): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = "deboTrack";
  const ws = wb.addWorksheet(sheetName.slice(0, 31));
  ws.addRow(headers).font = { bold: true };
  ws.views = [{ state: "frozen", ySplit: 1 }];
  for (const r of rows) ws.addRow(r.map((c) => (typeof c === "number" ? c : safeCell(c))));
  ws.columns.forEach((col, i) => {
    const longest = Math.max(headers[i]?.length ?? 8, ...rows.slice(0, 200).map((r) => String(r[i] ?? "").length));
    col.width = Math.min(40, Math.max(10, longest + 2));
  });
  return Buffer.from(await wb.xlsx.writeBuffer());
}
