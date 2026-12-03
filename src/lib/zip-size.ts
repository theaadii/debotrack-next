import { inflateRawSync } from "node:zlib";

/**
 * Whether a zip (an .xlsx is one) unpacks to at most `limit` bytes. A small crafted file can unpack to gigabytes and take
 * the server's memory with it, and the sizes written inside the file can lie, so every entry is really unpacked, stopping
 * at the limit. Anything unreadable counts as "no".
 */
export function unzipsWithin(zip: Buffer, limit: number): boolean {
  try {
    let end = zip.length - 22;
    while (end >= 0 && zip.readUInt32LE(end) !== 0x06054b50) end--;
    if (end < 0) return false;
    // The directory must be where the file says: the Excel reader treats leading bytes as junk and shifts every offset,
    // so a decoy there would be checked instead of what is opened. ZIP64 markers send it elsewhere too; no sheet needs them.
    if (end !== zip.readUInt32LE(end + 16) + zip.readUInt32LE(end + 12) || [4, 6, 8, 10].some((o) => zip.readUInt16LE(end + o) === 0xffff)) return false;
    let at = zip.readUInt32LE(end + 16);
    let left = limit;
    let entries = 0;
    // Walk the central directory the way the Excel reader does: for as long as there are records.
    while (at + 46 <= zip.length && zip.readUInt32LE(at) === 0x02014b50) {
      const method = zip.readUInt16LE(at + 10);
      const packed = zip.readUInt32LE(at + 20);
      const local = zip.readUInt32LE(at + 42);
      const from = local + 30 + zip.readUInt16LE(local + 26) + zip.readUInt16LE(local + 28);
      if (from + packed > zip.length) return false;
      const data = zip.subarray(from, from + packed);
      if (method !== 0 && method !== 8) return false;
      left -= method === 0 ? data.length : inflateRawSync(data, { maxOutputLength: Math.max(1, left) }).length;
      if (left < 0) return false;
      at += 46 + zip.readUInt16LE(at + 28) + zip.readUInt16LE(at + 30) + zip.readUInt16LE(at + 32);
      entries++;
    }
    return entries > 0;
  } catch {
    return false;
  }
}
