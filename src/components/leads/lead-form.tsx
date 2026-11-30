"use client";

import Link from "next/link";
import { useActionState, useRef, useState } from "react";
import { ActionBar, ErrorSummary, useFormBehaviour } from "@/components/form-chrome";
import { MatchHint } from "@/components/learners/match-hint";
import { KindPlace } from "@/components/learners/kind-place";
import { echoKey, FormStateProvider } from "@/components/forms";
import { Card, CardTitle } from "@/components/ui/card";
import { Field, Input, Select, Textarea } from "@/components/ui/field";
import { computeFinalFee } from "@/lib/fees";
import type { FormState } from "@/lib/form-state";
import { formatMoney, isReferral } from "@/lib/utils";
import { CONTACT_HINT } from "@/components/learners/learner-fields";
import type { Options } from "@/server/options";
import { Blank } from "@/components/ui/blank";
import { DateInput } from "@/components/ui/date-input";

export type LeadFormValues = Partial<Record<
  | "learner_id" | "name" | "phone" | "email" | "kind" | "college_id" | "company" | "work_designation" | "experience_years" | "branch" | "year" | "city" | "qualification"
  | "source_id" | "referred_by" | "owner_id" | "expected_close_date" | "program_id" | "batch_id"
  | "discount_type" | "discount_value" | "remarks",
  string
>>;

export function LeadForm({
  action,
  options,
  initial,
  canPickOwner,
  meId,
  currentOwner,
  submitLabel,
  cancelHref,
  linkedLearner,
  learnerId,
}: {
  action: (state: FormState, form: FormData) => Promise<FormState>;
  options: Options;
  initial: LeadFormValues;
  canPickOwner: boolean;
  meId: number;
  /** The saved owner: kept as a choice even when they are no longer active, so saving never reassigns silently. */
  currentOwner?: { id: number; name: string } | null;
  submitLabel: string;
  cancelHref: string;
  linkedLearner?: boolean;
  learnerId?: number;
}) {
  const [state, formAction, pending] = useActionState<FormState, FormData>(action, {});
  const ref = useRef<HTMLFormElement>(null);
  const dirty = useFormBehaviour(ref, state, pending);
  const v = (k: keyof LeadFormValues) => state.values?.[k] ?? initial[k] ?? "";
  const err = (k: string) => state.fieldErrors?.[k];

  const [programId, setProgramId] = useState(v("program_id"));
  const [batchId, setBatchId] = useState(v("batch_id"));
  const [discountType, setDiscountType] = useState(v("discount_type"));
  const [discountValue, setDiscountValue] = useState(v("discount_value"));
  const [sourceId, setSourceId] = useState(v("source_id"));
  const editing = learnerId !== undefined;
  const referral = isReferral(options.sources.find((s) => String(s.id) === sourceId)?.name);

  const program = options.programs.find((p) => String(p.id) === programId);
  const batch = program?.batches.find((b) => String(b.id) === batchId);
  const courseFee = batch ? batch.fee : null;
  const finalFee = computeFinalFee(courseFee, discountType === "percent" || discountType === "fixed" ? discountType : null, Number(discountValue) || 0);


  return (
    <FormStateProvider value={state}>
    <form ref={ref} action={formAction} className="space-y-4" noValidate>
      <ErrorSummary state={state} />
      <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_300px]">
      <div className="max-w-3xl space-y-4">
      {initial.learner_id && <input type="hidden" name="learner_id" value={initial.learner_id} />}

      <Card>
        <CardTitle className="mb-1">Student</CardTitle>
        {linkedLearner ? (
          <p className="mb-3 text-xs text-muted-foreground">This lead is linked to an existing learner. Blank details are filled in; saved ones stay as they are.</p>
        ) : (
          <p className="mb-3 text-xs text-muted-foreground">If this phone or email is already saved, the lead is linked to that learner instead of making a duplicate.</p>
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
            <Field label="Counsellor" htmlFor="owner_id">
              <Select key={echoKey(state, "owner_id")} id="owner_id" name="owner_id" defaultValue={v("owner_id") || (editing ? "" : String(meId))}>
                {/* Editing a lead nobody looks after keeps it that way unless someone is chosen. */}
                {editing && !initial.owner_id && <option value="">Unassigned</option>}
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
              }}
            >
              <option value="">None</option>
              {options.programs.map((p) => (
                <option key={p.id} value={p.id}>{p.name}</option>
              ))}
            </Select>
          </Field>
          <Field label="Batch" htmlFor="batch_id" error={err("batch_id")} hint={program && program.batches.length === 0 ? "This program has no active batches." : undefined}>
            <Select id="batch_id" name="batch_id" value={batchId} onChange={(e) => setBatchId(e.target.value)} disabled={!program}>
              <option value="">{program ? "None" : "Choose a program first"}</option>
              {program?.batches.map((b) => (
                <option key={b.id} value={b.id}>{b.name}</option>
              ))}
            </Select>
          </Field>

          <div className="grid grid-cols-[1fr_1fr] gap-3 md:col-span-2">
            <Field label="Discount" htmlFor="discount_type" error={err("discount_type")}>
              <Select id="discount_type" name="discount_type" searchable={false} value={discountType} onChange={(e) => setDiscountType(e.target.value)}>
                <option value="">None</option>
                <option value="percent">Percent (%)</option>
                <option value="fixed">Fixed (₹)</option>
              </Select>
            </Field>
            <Field label={discountType === "percent" ? "Percent off" : "Amount off"} htmlFor="discount_value" error={err("discount_value")}>
              <Input
                id="discount_value"
                name="discount_value"
                type="number"
                inputMode="decimal"
                min="0"
                step="any"
                value={discountValue}
                onChange={(e) => setDiscountValue(e.target.value)}
                disabled={!discountType}
              />
            </Field>
          </div>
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
          <p className="mt-3 text-xs text-muted-foreground">{courseFee === null ? "Choose a batch to see the fee. The fee comes from the batch and can't be typed in." : "The course fee comes from the batch. Only the discount can be changed."}</p>
        </Card>
      </aside>
      </div>

      <ActionBar pending={pending} submitLabel={submitLabel} cancelHref={cancelHref} dirty={dirty} />
    </form>
    </FormStateProvider>
  );
}
