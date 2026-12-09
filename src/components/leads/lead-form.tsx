"use client";

import Link from "next/link";
import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { ActionBar, ErrorSummary, keepValues, useFormBehaviour } from "@/components/form-chrome";
import { MatchHint } from "@/components/learners/match-hint";
import { DuplicateDialog } from "@/components/learners/duplicate-dialog";
import { KindPlace } from "@/components/learners/kind-place";
import { echoKey, FormStateProvider } from "@/components/forms";
import { Card, CardTitle } from "@/components/ui/card";
import { Field, Input, Select, Textarea } from "@/components/ui/field";
import { computeFinalFee, courseFeeFor } from "@/lib/fees";
import { useFormAction } from "@/lib/form-action";
import type { FormState } from "@/lib/form-state";
import { canPick } from "@/lib/owner";
import { formatMoney, isReferral } from "@/lib/utils";
import { CONTACT_HINT } from "@/components/learners/learner-fields";
import type { Options } from "@/server/options";
import { Blank } from "@/components/ui/blank";
import { DateInput } from "@/components/ui/date-input";
import { VersionField } from "@/components/version-field";

export type LeadFormValues = Partial<Record<
  | "learner_id" | "name" | "phone" | "email" | "kind" | "college_id" | "company" | "work_designation" | "experience_years" | "branch" | "year" | "city" | "qualification"
  | "source_id" | "referred_by" | "owner_id" | "expected_close_date" | "program_id" | "batch_id"
  | "discount_type" | "discount_value" | "remarks",
  string
>>;

/** Starts clean on each visit and when the saved values change (see ActionForm). */
export function LeadForm(props: React.ComponentProps<typeof LeadFormBody>) {
  const { bfcacheId } = useRouter();
  return <LeadFormBody key={bfcacheId + JSON.stringify(props.initial)} {...props} />;
}

function LeadFormBody({
  action,
  options,
  initial,
  canPickOwner,
  meId,
  currentOwner,
  ownerBarred,
  submitLabel,
  cancelHref,
  linkedLearner,
  learnerId,
  saved,
  version,
}: {
  action: (state: FormState, form: FormData) => Promise<FormState>;
  options: Options;
  initial: LeadFormValues;
  canPickOwner: boolean;
  meId: number;
  /** The saved owner: kept as a choice even when they are no longer active, so saving never reassigns silently. */
  currentOwner?: { id: number; name: string } | null;
  /** The saved owner is not an Administrator or Counsellor (Super Admin or custom role): someone else must be chosen. */
  ownerBarred?: boolean;
  submitLabel: string;
  cancelHref: string;
  linkedLearner?: boolean;
  learnerId?: number;
  /** Editing: the lead's batch and course fee as saved. The fee stays until a different batch is picked. */
  saved?: { batchId: string; courseFee: number | null };
  /** Editing: the fingerprint of the saved values (server/version.ts). */
  version?: string;
}) {
  const [state, formAction, pending] = useFormAction<FormState>(action);
  const ref = useRef<HTMLFormElement>(null);
  const dirty = useFormBehaviour(ref, state, pending);
  const v = (k: keyof LeadFormValues) => state.values?.[k] ?? initial[k] ?? "";
  const err = (k: string) => state.fieldErrors?.[k];
  const meOk = canPick(options.counsellors, meId);

  const [programId, setProgramId] = useState(v("program_id"));
  const [batchId, setBatchId] = useState(v("batch_id"));
  const [discountType, setDiscountType] = useState<"percent" | "fixed">(v("discount_type") === "fixed" ? "fixed" : "percent");
  const [discountValue, setDiscountValue] = useState(v("discount_value"));
  // The final fee as typed; null = show what the discount works out to.
  const [feeText, setFeeText] = useState<string | null>(null);
  const [sourceId, setSourceId] = useState(v("source_id"));
  const editing = learnerId !== undefined;
  const referral = isReferral(options.sources.find((s) => String(s.id) === sourceId)?.name);

  const program = options.programs.find((p) => String(p.id) === programId);
  const batch = program?.batches.find((b) => String(b.id) === batchId);
  const courseFee = courseFeeFor(saved, batchId, batch ? batch.fee : null);
  const kept = saved?.batchId === batchId ? saved.courseFee : null;
  const finalFee = computeFinalFee(courseFee, discountType, Number(discountValue) || 0);
  const typedFee = feeText ? Number(feeText) : null;
  const feeOutside = courseFee !== null && typedFee !== null && (typedFee > courseFee || typedFee < 0);

  // Same as the LMS: type either the discount or the final fee and the other follows.
  const typeFee = (text: string) => {
    setFeeText(text);
    const fee = Number(text);
    if (!text) setDiscountValue("");
    else if (courseFee !== null && fee >= 0 && fee <= courseFee) {
      const off = Math.round((courseFee - fee) * 100) / 100;
      setDiscountType("fixed");
      setDiscountValue(off ? String(off) : "");
    } else setDiscountValue(""); // not what the keystrokes on the way there worked out to
  };

  return (
    <FormStateProvider value={state}>
    <form ref={ref} action={formAction} onSubmit={keepValues(formAction)} className="space-y-4" noValidate>
      <ErrorSummary state={state} />
      {version && <VersionField value={version} />}
      <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_300px]">
      <div className="max-w-3xl space-y-4">
      {initial.learner_id && <input type="hidden" name="learner_id" value={initial.learner_id} />}

      <Card>
        <CardTitle className="mb-1">Student</CardTitle>
        {linkedLearner ? (
          <p className="mb-3 text-xs text-muted-foreground">This lead is linked to an existing learner. Blank details are filled in; saved ones stay as they are.</p>
        ) : (
          <p className="mb-3 text-xs text-muted-foreground">If this phone or email is already saved, you&apos;ll be asked whether to link them or keep them separate.</p>
        )}
        <div className="grid gap-4 md:grid-cols-2">
          <Field label="Student name" htmlFor="name" required error={err("name")} className="md:col-span-2">
            <Input id="name" name="name" defaultValue={v("name")} autoComplete="off" maxLength={120} aria-required aria-invalid={err("name") ? true : undefined} aria-describedby={err("name") ? "name-error" : undefined} />
          </Field>
          <Field label="Phone" htmlFor="phone" required error={err("phone")} hint={`${CONTACT_HINT} Several numbers: separate with commas.`}>
            <Input id="phone" name="phone" type="tel" inputMode="tel" defaultValue={v("phone")} autoComplete="off" maxLength={80} placeholder="98765 43210" aria-invalid={err("phone") ? true : undefined} aria-describedby={err("phone") ? "phone-error" : "phone-hint"} />
          </Field>
          <Field label="Email" htmlFor="email" required error={err("email")} hint={CONTACT_HINT}>
            <Input id="email" name="email" type="email" defaultValue={v("email")} autoComplete="off" maxLength={254} placeholder="name@example.com" aria-invalid={err("email") ? true : undefined} aria-describedby={err("email") ? "email-error" : "email-hint"} />
          </Field>
          <MatchHint mode="enquiry" except={learnerId ?? (Number(initial.learner_id) || undefined)} />
          <KindPlace d={initial} colleges={options.colleges} degrees={options.degrees} branches={options.branches} />
          <Field label="City" htmlFor="city">
            <Input id="city" name="city" defaultValue={v("city")} autoComplete="off" />
          </Field>
        </div>
      </Card>

      <Card>
        <CardTitle className="mb-3">Lead details</CardTitle>
        <div className="grid gap-4 md:grid-cols-2">
          <Field label="Lead source" htmlFor="source_id" error={err("source_id")}>
            <Select id="source_id" name="source_id" value={sourceId} onChange={(e) => setSourceId(e.target.value)} aria-invalid={err("source_id") ? true : undefined}>
              <option value="">None</option>
              {options.sources.map((s) => (
                <option key={s.id} value={s.id}>{s.name}</option>
              ))}
            </Select>
          </Field>
          {referral && (
            <Field label="Referred by" htmlFor="referred_by" required error={err("referred_by")} hint="Who sent this learner to us.">
              <Input id="referred_by" name="referred_by" defaultValue={v("referred_by")} autoComplete="off" maxLength={200} aria-required aria-invalid={err("referred_by") ? true : undefined} aria-describedby={err("referred_by") ? "referred_by-error" : "referred_by-hint"} />
            </Field>
          )}
          {canPickOwner && (
            <Field label="Counsellor" htmlFor="owner_id" error={err("owner_id")}>
              <Select key={echoKey(state, "owner_id")} id="owner_id" name="owner_id" defaultValue={v("owner_id") || (!editing && meOk ? String(meId) : "")}>
                {/* Editing a lead nobody looks after keeps it that way unless someone is chosen; the Super Admin can't be a counsellor, so a new lead of theirs starts unassigned. */}
                {ownerBarred ? <option value="">Choose counsellor</option> : (editing ? !initial.owner_id : !meOk) && <option value="">Unassigned</option>}
                {currentOwner && !options.counsellors.some((u) => u.id === currentOwner.id) && <option value={currentOwner.id}>{currentOwner.name} (disabled)</option>}
                {options.counsellors.map((u) => (
                  <option key={u.id} value={u.id}>{u.name}</option>
                ))}
              </Select>
            </Field>
          )}
          <Field label="Expected enrolment date" htmlFor="expected_close_date" error={err("expected_close_date")}>
            <DateInput key={echoKey(state, "expected_close_date")} id="expected_close_date" name="expected_close_date" defaultValue={v("expected_close_date")} aria-invalid={err("expected_close_date") ? true : undefined} />
          </Field>

          <Field label="Program" htmlFor="program_id" error={err("program_id")}>
            <Select
              id="program_id"
              name="program_id"
              value={programId}
              onChange={(e) => {
                setProgramId(e.target.value);
                setBatchId("");
                setFeeText(null);
              }}
            >
              <option value="">None</option>
              {options.programs.map((p) => (
                <option key={p.id} value={p.id}>{p.name}</option>
              ))}
            </Select>
          </Field>
          <Field label="Batch" htmlFor="batch_id" error={err("batch_id")} hint={program && program.batches.length === 0 ? "This program has no active batches." : undefined}>
            <Select id="batch_id" name="batch_id" value={batchId} onChange={(e) => { setBatchId(e.target.value); setFeeText(null); }} disabled={!program}>
              <option value="">{program ? "None" : "Choose a program first"}</option>
              {program?.batches.map((b) => (
                <option key={b.id} value={b.id}>{b.name}</option>
              ))}
            </Select>
          </Field>

          <input type="hidden" name="discount_type" value={discountValue ? discountType : ""} />
          {feeOutside && <input type="hidden" name="fee_above" value="1" />}
          <Field label="Discount" htmlFor="discount_value" error={err("discount_value") ?? err("discount_type")}>
            <div className="flex">
              <Input
                id="discount_value"
                name="discount_value"
                type="number"
                inputMode="decimal"
                min="0"
                max={discountType === "percent" ? 100 : undefined}
                step="any"
                value={discountValue}
                onChange={(e) => {
                  setDiscountValue(e.target.value);
                  setFeeText(null);
                }}
                placeholder="0"
                className="rounded-r-none"
                aria-invalid={err("discount_value") || err("discount_type") ? true : undefined}
              />
              <div role="group" aria-label="Discount type" className="flex shrink-0">
                {([["percent", "%", "Percent"], ["fixed", "₹", "Rupees"]] as const).map(([type, sign, name]) => (
                  <button
                    key={type}
                    type="button"
                    aria-label={name}
                    aria-pressed={discountType === type}
                    onClick={(e) => {
                      setDiscountType(type);
                      setFeeText(null);
                      // So the unsaved-changes check notices.
                      e.currentTarget.dispatchEvent(new Event("change", { bubbles: true }));
                    }}
                    className={"w-10 border-y border-r border-border text-sm font-bold last:rounded-r-lg " + (discountType === type ? "bg-brand text-brand-foreground" : "bg-card hover:bg-muted")}
                  >
                    {sign}
                  </button>
                ))}
              </div>
            </div>
          </Field>
          <Field
            label="Final fee (₹)"
            htmlFor="final_fee"
            hint={courseFee === null ? "Choose a batch first." : "Type it to set the discount."}
            error={feeOutside ? (typedFee! > courseFee! ? `Above the course fee of ${formatMoney(courseFee!)}.` : "The fee can't be negative.") : undefined}
          >
            <Input id="final_fee" type="number" inputMode="numeric" min="0" step="1" value={feeText ?? (finalFee === null ? "" : String(finalFee))} onChange={(e) => typeFee(e.target.value)} onBlur={() => { if (!feeOutside) setFeeText(null); }} disabled={courseFee === null} aria-invalid={feeOutside || undefined} aria-describedby={feeOutside ? "final_fee-error" : "final_fee-hint"} />
          </Field>
          <Field label="Remarks" htmlFor="remarks" className="md:col-span-2">
            <Textarea id="remarks" name="remarks" defaultValue={v("remarks")} maxLength={2000} />
          </Field>
        </div>
      </Card>

      <p className="text-xs text-muted-foreground">
        Need a program or batch that isn&apos;t listed? <Link href="/programs" className="text-brand underline">Manage programs</Link>.
      </p>
      </div>

      <aside aria-label="Fee summary" className="xl:sticky xl:top-20">
        <Card>
          <CardTitle className="mb-3">Fee summary</CardTitle>
          <dl className="space-y-2 text-sm">
            <div className="flex justify-between gap-3">
              <dt className="text-muted-foreground">Program</dt>
              <dd className="text-right font-medium">{program?.name ?? <Blank />}</dd>
            </div>
            <div className="flex justify-between gap-3">
              <dt className="text-muted-foreground">Batch</dt>
              <dd className="text-right font-medium">{batch?.name ?? <Blank />}</dd>
            </div>
            <div className="flex justify-between gap-3">
              <dt className="text-muted-foreground">Course fee</dt>
              <dd className="font-medium">{courseFee === null ? <Blank /> : formatMoney(courseFee)}</dd>
            </div>
            <div className="flex justify-between gap-3">
              <dt className="text-muted-foreground">Discount</dt>
              <dd className="font-medium">
                {courseFee !== null && finalFee !== null && courseFee - finalFee > 0 ? `− ${formatMoney(courseFee - finalFee)}${discountType === "percent" ? ` (${Number(discountValue)}%)` : ""}` : "None"}
              </dd>
            </div>
            <div className="flex items-baseline justify-between gap-3 border-t border-border pt-3">
              <dt className="font-bold">Final fee</dt>
              <dd className="text-xl font-extrabold text-brand" aria-live="polite">{finalFee === null ? <Blank /> : formatMoney(finalFee)}</dd>
            </div>
          </dl>
          <p className="mt-3 text-xs text-muted-foreground">{courseFee === null ? "Choose a batch to see the fee." : kept !== null && batch && kept !== batch.fee ? "The course fee saved on this lead. The batch's price has changed since; picking a different batch uses that batch's fee." : "The course fee comes from the batch. Change the discount, or type the final fee."}</p>
        </Card>
      </aside>
      </div>

      <ActionBar pending={pending} submitLabel={submitLabel} cancelHref={cancelHref} dirty={dirty} />
    </form>
    <DuplicateDialog state={state} formRef={ref} action={formAction} />
    </FormStateProvider>
  );
}
