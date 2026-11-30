/**
 * The starting Degree / Course and Branch / Stream lists (used by `db:seed`). The lists themselves live in the database
 * and are edited under Settings → Degrees & branches. Both fields stay optional.
 */
export const DEFAULT_DEGREES = [
  "BE", "B.Tech", "ME", "M.Tech", "Integrated M.Tech", "BCA", "MCA", "B.Sc", "B.Sc (Computer Science)", "B.Sc (IT)", "M.Sc",
  "M.Sc (Computer Science)", "BBA", "MBA", "B.Com", "M.Com", "BA", "MA", "Diploma", "B.Pharm", "Pharm.D", "PhD", "12th / HSC", "Other",
] as const;

export const DEFAULT_BRANCHES = [
  "Computer Engineering", "Computer Science", "Computer Science and Design", "Information Technology",
  "Artificial Intelligence and Data Science", "Artificial Intelligence and Machine Learning", "Data Science", "Cyber Security",
  "Automation and Robotics", "Electronics and Computer Engineering", "Electronics and Telecommunication", "Electronics Engineering",
  "Electrical Engineering", "Instrumentation Engineering", "Mechanical Engineering", "Mechatronics", "Civil Engineering",
  "Chemical Engineering", "Biotechnology", "Computer Applications", "Commerce", "Management", "Pharmacy", "Other",
] as const;

import { normalizeHeader as key } from "./csv-schema";

export { key as listKey };

/** A typed or imported value written the list's way ("b. e" → "BE"); a value not in the list is kept as it was. */
export function fromList(list: readonly string[], raw: string | null | undefined): string | null {
  const v = raw?.trim();
  if (!v) return null;
  return list.find((x) => key(x) === key(v)) ?? v;
}

/** The list as dropdown options, plus a saved value that isn't in it (older free-text entries stay selectable). */
export function listOptions(list: readonly string[], saved?: string | number | null) {
  const extra = saved && !list.includes(String(saved)) ? [String(saved)] : [];
  return [...extra, ...list].map((x) => ({ value: x, label: x }));
}
