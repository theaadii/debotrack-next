import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

const inr = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 });

export function formatMoney(value: number | string | null | undefined): string {
  if (value === null || value === undefined || value === "") return "N/A";
  const n = Number(value);
  return Number.isFinite(n) ? inr.format(n) : "N/A";
}

/** Everyone using the CRM is in India: show and compare dates in IST, not in the server's time zone (UTC on Vercel). */
export const IST = "Asia/Kolkata";

/** Today's date in IST as YYYY-MM-DD, optionally `days` ahead. */
export function istDate(days = 0): string {
  return new Date(Date.now() + days * 864e5).toLocaleDateString("en-CA", { timeZone: IST });
}

const dmy = new Intl.DateTimeFormat("en-GB", { day: "2-digit", month: "2-digit", year: "numeric", timeZone: IST });
const hm = new Intl.DateTimeFormat("en-IN", { hour: "numeric", minute: "2-digit", timeZone: IST });

function toDate(value: Date | string | null | undefined): Date | null {
  if (!value) return null;
  const d = typeof value === "string" ? new Date(value) : value;
  return Number.isNaN(d.getTime()) ? null : d;
}

/** Every date on screen and in exports reads dd-mm-yyyy (in IST), e.g. 29-11-2026. */
export function formatDate(value: Date | string | null | undefined): string {
  const d = toDate(value);
  return d ? dmy.format(d).replaceAll("/", "-") : "N/A";
}

/** dd-mm-yyyy and the time, e.g. 29-11-2026, 7:43 pm. */
export function formatDateTime(value: Date | string | null | undefined): string {
  const d = toDate(value);
  return d ? `${formatDate(d)}, ${hm.format(d)}` : "N/A";
}

/** A typed or spreadsheet date, dd-mm-yyyy (also with / or .) or yyyy-mm-dd, as yyyy-mm-dd; null when it isn't a real date. */
export function parseDay(s: string | null | undefined): string | null {
  const t = (s ?? "").trim();
  const dmyHit = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/.exec(t);
  const iso = dmyHit ? null : /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(t);
  if (!dmyHit && !iso) return null;
  const [dd, mm, yyyy] = dmyHit ? [+dmyHit[1]!, +dmyHit[2]!, +dmyHit[3]!] : [+iso![3]!, +iso![2]!, +iso![1]!];
  const d = new Date(Date.UTC(yyyy, mm - 1, dd));
  return d.getUTCDate() === dd && d.getUTCMonth() === mm - 1 ? d.toISOString().slice(0, 10) : null;
}

export function initials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]!.toUpperCase())
    .join("");
}

export function yearLabel(year: number | null | undefined): string {
  if (!year) return "N/A";
  const suffix = year === 1 ? "st" : year === 2 ? "nd" : year === 3 ? "rd" : "th";
  return `${year}${suffix} Year`;
}

/** Collapses runs of whitespace into single spaces ("  Asha   Rao " → "Asha Rao"). */
export function tidy(value: string): string {
  return value.replace(/\s+/g, " ").trim();
}

/**
 * A spreadsheet cell that means "nothing" reads back as empty, so it is saved as NULL: "N/A", "NA", "n.a.", "-", "null",
 * "none", "nil", "not available" (exports write N/A for "never set"; other people's sheets use the rest). Not for names.
 */
export const blankish = (s: string) => {
  const t = s.replace(/[\u200B-\u200D\uFEFF]/g, "").trim();
  return !t || /^(#?n\.?\/?a\.?|[-–—_.?]+|null|none|nil|nan|undefined|not (available|applicable|mentioned|known))\.?$/i.test(t) ? "" : s;
};

/** A name cell that is only a placeholder ("N/A", "-", "null"); real names like "Nil" are kept. */
export const placeholderName = (s: string) => /^(#?n\/?a|[-–—_.?]+|null|undefined)$/i.test(s.trim());

/** Reads a form value as a trimmed string ("" when missing). */
export function str(form: FormData, key: string): string {
  const v = form.get(key);
  return typeof v === "string" ? v.trim() : "";
}

export function optional(form: FormData, key: string): string | null {
  const v = str(form, key);
  return v === "" ? null : v;
}

export function optionalInt(form: FormData, key: string): number | null {
  const v = str(form, key);
  if (v === "") return null;
  const n = Number.parseInt(v, 10);
  return Number.isFinite(n) ? n : null;
}

export function optionalNumber(form: FormData, key: string): number | null {
  const v = str(form, key).replace(/,/g, "");
  if (v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

/** A record id from a URL segment: a positive integer that fits the database, otherwise NaN (callers answer 404). */
export function parseId(raw: unknown): number {
  const s = Array.isArray(raw) ? raw[0] : raw;
  return typeof s === "string" && /^[1-9]\d{0,8}$/.test(s) ? Number(s) : Number.NaN;
}

/**
 * How a person's name is shown. Names pasted from sheets are often ALL CAPS or all lower case, which
 * reads as shouting in a list; those are shown in Title Case. A name someone typed with mixed case is left alone,
 * and nothing stored is changed.
 */
export function niceName(name: string | null | undefined): string {
  if (!name) return "";
  const hasLetters = /\p{L}/u.test(name);
  if (!hasLetters || (name !== name.toUpperCase() && name !== name.toLowerCase())) return name;
  return name
    .toLowerCase()
    .replace(/(^|[\s\-'’.(])(\p{L})/gu, (_, sep: string, ch: string) => sep + ch.toUpperCase());
}

/** Enquiry titles built from a learner's name ("ASHA RAO - Enquiry") read as "Enquiry for Asha Rao". */
export function niceTitle(title: string | null | undefined): string {
  if (!title) return "";
  const m = /^(.+) - Enquiry$/.exec(title);
  return m ? `Lead for ${niceName(m[1])}` : title;
}

/** "Referral" (any case) is the lead source that asks who referred the learner. */
export const isReferral = (sourceName: string | null | undefined) => sourceName?.trim().toLowerCase() === "referral";

/** Years of experience is picked as a range; the database keeps the range's lower bound. */
export const EXPERIENCE_RANGES = [
  { value: 0, label: "0-1 years" },
  { value: 2, label: "2-3 years" },
  { value: 4, label: "4-5 years" },
  { value: 6, label: "5+ years" },
] as const;

export const experienceLabel = (n: number | null | undefined) =>
  n === null || n === undefined ? null : `${[...EXPERIENCE_RANGES].reverse().find((r) => n >= r.value)!.label} of experience`;

/** The line under a learner's college / company: branch and year for a student, designation and experience for a professional. */
export function placeDetail(l: { kind: string; branch: string | null; year: number | null; designation: string | null; experienceYears: number | null }): string {
  const parts = l.kind === "professional" ? [l.designation, experienceLabel(l.experienceYears)] : [l.branch, l.year ? yearLabel(l.year) : null];
  return parts.filter(Boolean).join(" · ");
}

/** A Type cell: "Student" / "Working professional" and the usual ways people write them; "" → null (the importer then uses Student). Unknown → undefined. */
export function parseKind(raw: string | null | undefined): "student" | "professional" | null | undefined {
  const s = (raw ?? "").trim().toLowerCase();
  if (!s) return null;
  // Students (and people not working yet) first, so "Student (part-time job)" or "Unemployed" never become professionals.
  if (/student|fresher|college|school|graduate|undergrad|^ug$|^pg$|unemploy|not working|job ?seeker|looking for/.test(s)) return "student";
  if (/prof|working|employ|job|corporate|industry|^wp$/.test(s)) return "professional";
  return undefined;
}

/** A Years of Experience cell ("3", "2-3 years", "5+", "fresher", "6 yrs") as the stored range value (0, 2, 4 or 6); unreadable → null. */
export function parseExperience(raw: string | null | undefined): number | null {
  const s = (raw ?? "").trim().toLowerCase();
  if (!s) return null;
  if (/fresher/.test(s)) return 0;
  // An Excel cell like "2-3" that became a date ("2026-03-02") is not an experience.
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return null;
  const m = /(\d+(?:\.\d+)?)/.exec(s);
  if (!m) return null;
  const n = Number(m[1]) / (/month|mon\b|mos?\b/.test(s) ? 12 : 1);
  if (n > 60) return null;
  if (/\+/.test(s) && n >= 5) return 6;
  return n < 2 ? 0 : n < 4 ? 2 : n < 6 ? 4 : 6;
}
