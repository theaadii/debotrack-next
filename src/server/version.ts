import "server-only";
import { createHash } from "node:crypto";

/**
 * Two people editing: an edit form carries a fingerprint of the values it started from, and saving is refused when the
 * record no longer has those values. Only the fields the form edits count, so an unrelated change (a note logged, a
 * status moved) doesn't get in the way.
 */
const FIELDS = {
  lead: ["learner", "phones", "emails", "kind", "collegeId", "company", "workDesignation", "experienceYears", "branch", "year", "city", "qualification", "sourceId", "referredBy", "ownerId", "expectedCloseDate", "programId", "batchId", "courseFee", "discountType", "discountValue", "remarks"],
  learner: ["name", "phones", "emails", "kind", "collegeId", "company", "workDesignation", "experienceYears", "branch", "year", "city", "qualification", "ownerId"],
  quote: ["subject", "description", "expiredAt", "ownerId", "leadId", "learnerId", "recipientKind", "recipientName", "recipientContact", "billingAddress", "adjustmentAmount", "items"],
  role: ["name", "description", "permissionType", "permissions", "viewScope", "level"],
  user: ["name", "email", "roleId"],
  program: ["name", "description", "active"],
  batch: ["programId", "name", "fee", "seats", "startDate", "active"],
  college: ["name", "city", "website"],
  connection: ["name", "designation", "branch", "phone", "email", "collegeId", "notes"],
} as const;

const ITEM = ["sku", "name", "quantity", "price", "discountKind", "discountValue", "taxPercent"] as const;

/** A record that carries every field its form edits: leaving one out is a type error, not a weaker check. */
type Versioned<K extends keyof typeof FIELDS> = Record<(typeof FIELDS)[K][number], unknown>;

export function versionOf<K extends keyof typeof FIELDS>(kind: K, record: Versioned<K>): string {
  const row = record as Record<string, unknown>;
  const values = FIELDS[kind].map((f) => (f === "items" ? (row[f] as Record<string, unknown>[]).map((it) => ITEM.map((k) => it[k] ?? null)) : (row[f] ?? null)));
  return createHash("sha1").update(JSON.stringify(values)).digest("base64url");
}

/** The form's fingerprint no longer matches. A request without one isn't checked. */
export const isStale = <K extends keyof typeof FIELDS>(form: FormData, kind: K, record: Versioned<K>) => {
  const sent = form.get("version");
  return typeof sent === "string" && sent !== "" && sent !== versionOf(kind, record);
};

export const STALE = "Someone else saved changes to this after you opened it, so nothing was saved. Leave this page and open it again to see their changes, then make yours.";
