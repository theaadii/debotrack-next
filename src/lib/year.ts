/** Finished studying: stored as the value after the last year, shown as "Graduate". */
export const GRADUATE = 6;
const LAST_YEAR = 5;

/** The Year of Study choices: 1st to 5th Year, then Graduate. */
export const STUDY_YEARS = [1, 2, 3, 4, 5, GRADUATE] as const;

/**
 * Engineering streams call the years FE / SE / TE / BE (and FY / SY / TY for degrees); "final" is the last year (4).
 * Single letters are not accepted outside roman numerals ("I", "II", ...) so ordinary words never match.
 */
const WORDS: Record<string, number> = {
  first: 1, second: 2, third: 3, fourth: 4, fifth: 5, final: 4,
  i: 1, ii: 2, iii: 3, iv: 4, v: 5,
  fe: 1, se: 2, te: 3, be: 4,
  fy: 1, sy: 2, ty: 3, ly: 4,
  freshman: 1, sophomore: 2, junior: 3, senior: 4,
};

const ROMAN = ["i", "ii", "iii", "iv", "v", "vi", "vii", "viii", "ix", "x"];
const GRADUATED = /\b(graduate|graduated|grad|passout|pass out|passed out|alumni|alumnus|completed)\b/;
/** "not completed", "will graduate 2027", "yet to pass out" (but not "graduated, not placed"). */
const NOT_YET = /\b(not|will|yet|expected|under)( \w+){0,2}? ?(graduat|grad\b|pass|complet)|\b(graduate|passout|pass out|passed out) expected\b/;
const ORDINALS = ["first", "second", "third", "fourth", "fifth", "sixth", "seventh", "eighth"];
/** A semester with its number on either side ("5th Sem", "Sem VI", "Fifth Semester"). */
const SEMESTER = new RegExp(`(?:\\b(\\d+|[ivx]+|${ORDINALS.join("|")}) ?)?(?<![a-z])sem(?:ester)?(?![a-z])(?: ?(\\d+|[ivx]+)\\b)?`);

const inRange = (n: number) => (n >= 1 && n <= LAST_YEAR ? n : null);

/** The year in text that has no semester left in it. */
function statedYear(text: string): number | null {
  const s = text.replace(/\b(year|yr|yrs)\b/g, " ").trim();
  const digit = s.match(/\d+/);
  if (digit) return inRange(Number(digit[0]));
  for (const token of s.split(/\s+/)) if (token in WORDS) return WORDS[token]!;
  return null;
}

/**
 * The value written beside the word "year" in text that also names a semester. With a value on both sides, the one next
 * to "sem" is the semester's: "3 year 5 sem" and "sem 5 year 3" are both 3rd year.
 */
function besideYear(s: string): string | undefined {
  const words = s.replace(/(\d)(?=sem)/g, "$1 ").split(" ");
  const isValue = (j: number) => /^\d+$/.test(words[j] ?? "") || (words[j] ?? "") in WORDS;
  const bySem = (j: number) => [words[j - 1], words[j + 1]].some((w) => /^sem(ester)?$/.test(w ?? ""));
  for (const [i, word] of words.entries()) {
    if (word !== "year" && word !== "yr") continue;
    const near = [i - 1, i + 1].filter(isValue);
    const at = near.find((j) => !bySem(j)) ?? (near.length === 1 ? near[0] : undefined);
    if (at !== undefined) return words[at];
  }
}

/**
 * "3", "3rd year", "Third", "III", "T.E.", "TE", "Third Year (TE)", "final year" → 3 / 3 / 3 / 3 / 3 / 3 / 3 / 4;
 * "Sem 5" → 3 (two semesters a year), but a year written beside it wins ("2nd Year, Sem 4" → 2);
 * "Graduate", "Graduated", "Pass out", "Alumni" → GRADUATE (not "undergraduate"). Anything else → null.
 */
export function parseYear(raw: string | null | undefined): number | null {
  if (!raw) return null;
  const s = raw
    .trim()
    .toLowerCase()
    .replace(/(?<=\b[a-z])\.(?=[a-z]\b)/g, "") // "t.e." → "te"
    .replace(/\./g, "")
    .replace(/(\d)(st|nd|rd|th)\b/g, "$1")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
  if (!s) return null;
  // "post graduate 1st year" is someone in 1st year.
  const studyingFurther = /\bpost ?grad/.test(s) && /\d/.test(s);
  if (!studyingFurther && GRADUATED.test(s) && !NOT_YET.test(s)) return GRADUATE;

  const semester = s.match(SEMESTER);
  if (!semester) return statedYear(s);
  const named = besideYear(s);
  if (named) return statedYear(named);
  const written = statedYear(s.replace(semester[0], " "));
  const sem = semester[2] ?? semester[1];
  if (written !== null || !sem) return written;
  const number = ROMAN.indexOf(sem) + 1 || ORDINALS.indexOf(sem) + 1 || Number(sem);
  return inRange(Math.ceil(number / 2));
}
