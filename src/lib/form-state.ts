/** What a form action sends back to its form: a message, per-field errors and the values to keep on screen. */
export type FormState = {
  error?: string;
  fieldErrors?: Record<string, string>;
  values?: Record<string, string>;
  duplicate?: Duplicate;
};

/** Nothing was saved: other learners have this phone / email, and the person has to say what to do. */
export type Duplicate = {
  /** `details`: phones, emails, city, lead count. `open` false = another counsellor's, so the name only. */
  matches: { id: number; name: string; details: string[]; open: boolean }[];
  /** Posted back as match_seen: the choice counts only while these are still the learners who match. */
  seen: string;
  /** What "Merge" does; absent when merging isn't offered. */
  merge?: string;
  separate: string;
};

/** The names password boxes use. What was typed in them is never put back into the page. */
const SECRETS = new Set(["password", "current", "confirm"]);

export function echo(form: FormData): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of form.entries()) if (typeof v === "string" && !k.startsWith("$") && !SECRETS.has(k)) out[k] = v;
  return out;
}
