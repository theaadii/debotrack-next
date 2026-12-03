export type DiscountType = "percent" | "fixed";

/**
 * Final fee = course fee less the discount (a percentage of it, or a fixed amount), in whole rupees.
 * The course fee itself is never changed. Returns null when there is no course fee.
 */
export function computeFinalFee(
  courseFee: number | null | undefined,
  discountType: DiscountType | null | undefined,
  discountValue: number | null | undefined,
): number | null {
  if (courseFee === null || courseFee === undefined || !Number.isFinite(courseFee)) return null;
  const value = discountValue ?? 0;
  if (!discountType || !(value > 0)) return Math.round(Math.max(0, courseFee));

  // Multiply before dividing: 1001 * (1 - 2.5 / 100) lands a hair under the half and rounds the wrong way.
  const final = discountType === "percent" ? (courseFee * (100 - Math.min(value, 100))) / 100 : courseFee - value;
  return Math.round(Math.max(0, final));
}

/** A lead keeps its saved course fee while it stays on the same batch; otherwise (or with none saved) the batch's fee. */
export function courseFeeFor(
  saved: { batchId: number | string | null; courseFee: number | null } | undefined,
  batchId: number | string | null,
  batchFee: number | null,
): number | null {
  return saved && saved.courseFee !== null && saved.batchId === batchId ? saved.courseFee : batchFee;
}

/** The one discount rule (lead form, import, bulk edit): 0 up to the whole fee. Returns why not, or null. */
export function discountProblem(
  type: string | null | undefined,
  value: number | null | undefined,
  courseFee: number | null | undefined,
): { field: "discount_type" | "discount_value"; message: string } | null {
  if (type && type !== "percent" && type !== "fixed") return { field: "discount_type", message: "Choose percent or fixed amount." };
  if (value === null || value === undefined || value === 0) return null;
  if (!Number.isFinite(value) || value < 0) return { field: "discount_value", message: "The discount cannot be negative." };
  if (!type) return { field: "discount_type", message: "Choose how the discount is given." };
  if (type === "percent" && value > 100) return { field: "discount_value", message: "A discount can't be more than 100%." };
  if (type === "fixed" && courseFee !== null && courseFee !== undefined && value > courseFee) return { field: "discount_value", message: "The discount can't be more than the course fee." };
  return null;
}
