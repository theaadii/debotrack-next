"use client";

import { Plus, Trash2 } from "lucide-react";
import { useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { ActionBar, ErrorSummary, keepValues, useFormBehaviour } from "@/components/form-chrome";
import { echoKey } from "@/components/forms";
import { Button } from "@/components/ui/button";
import { Card, CardTitle } from "@/components/ui/card";
import { Field, Input, Select, Textarea } from "@/components/ui/field";
import { LearnerPicker, type PickedLearner } from "@/components/quotes/learner-picker";
import { useFormAction } from "@/lib/form-action";
import type { FormState } from "@/lib/form-state";
import { calcLine, calcQuote, quoteItem, type DiscountKind, type QuoteItemValues } from "@/lib/quote-calc";
import { canPick } from "@/lib/owner";
import { formatMoney, istDate } from "@/lib/utils";
import type { Options } from "@/server/options";
import { DateInput } from "@/components/ui/date-input";
import { VersionField } from "@/components/version-field";

export type { QuoteItemValues };

export type QuoteFormValues = {
  subject: string;
  description: string;
  expired_at: string;
  owner_id: string;
  lead_id: string;
  adjustment: string;
  bill_address: string;
  bill_city: string;
  bill_state: string;
  bill_postcode: string;
  bill_country: string;
  recipient_kind: string;
  recipient_name: string;
  recipient_contact: string;
  learner: PickedLearner | null;
  items: QuoteItemValues[];
};

// Lines added in the browser; server-built lines are keyed "saved-…" / "lead", so the keys never clash.
let counter = 0;
const newItem = (over: Partial<Omit<QuoteItemValues, "key">> = {}) => quoteItem(`i${++counter}`, over);

const num = (s: string) => {
  const n = Number(s.replace(/,/g, ""));
  return Number.isFinite(n) ? n : 0;
};

/** Starts clean on each visit and when the saved values change (see ActionForm). */
export function QuoteForm(props: React.ComponentProps<typeof QuoteFormBody>) {
  const { bfcacheId } = useRouter();
  return <QuoteFormBody key={bfcacheId + JSON.stringify(props.initial)} {...props} />;
}

function QuoteFormBody({
  action,
  options,
  initial,
  canPickOwner,
  submitLabel,
  cancelHref,
  defaultValidDays,
  currentOwner,
  ownerBarred,
  meId,
  version,
}: {
  action: (state: FormState, form: FormData) => Promise<FormState>;
  options: Options;
  initial: QuoteFormValues;
  canPickOwner: boolean;
  submitLabel: string;
  cancelHref: string;
  /** New quotes: "Valid until" starts this many days from today when not given. */
  defaultValidDays?: number;
  /** Editing: the saved owner (null = nobody), kept as a choice even when they are no longer active. Absent on a new quote. */
  currentOwner?: { id: number; name: string } | null;
  /** The saved owner is not an Administrator or Counsellor (Super Admin or custom role): someone else must be chosen. */
  ownerBarred?: boolean;
  /** The signed-in person (new quote): "Me" only when they can be a counsellor. */
  meId?: number;
  /** Editing: the fingerprint of the saved values (server/version.ts). */
  version?: string;
}) {
  const [state, formAction, pending] = useFormAction<FormState>(action);
  const ref = useRef<HTMLFormElement>(null);
  const dirty = useFormBehaviour(ref, state, pending);
  const v = (k: keyof QuoteFormValues & string) => state.values?.[k] ?? (initial[k as keyof QuoteFormValues] as string) ?? "";
  const err = (k: string) => state.fieldErrors?.[k];

  const [kind, setKind] = useState(v("recipient_kind") || "learner");
  const [learner, setLearner] = useState<PickedLearner | null>(initial.learner);
  const [items, setItems] = useState<QuoteItemValues[]>(initial.items.length ? initial.items : [newItem()]);
  const [adjustment, setAdjustment] = useState(v("adjustment"));
  const [batchPick, setBatchPick] = useState("");
  const [city, setCity] = useState(v("bill_city"));
  // The server numbers item errors by position; remember which line was where, so removing one doesn't move errors.
  const [sent, setSent] = useState<string[]>([]);
  const submit = keepValues(formAction);

  const patch = (key: string, p: Partial<QuoteItemValues>) => setItems((list) => list.map((it) => (it.key === key ? { ...it, ...p } : it)));
  const totals = useMemo(
    () => calcQuote(items.map((it) => ({ quantity: Math.floor(num(it.quantity)), price: num(it.price), discountKind: it.discountKind, discountValue: num(it.discountValue), taxPercent: num(it.taxPercent) })), num(adjustment)),
    [items, adjustment],
  );

  const batches = options.programs.flatMap((p) => p.batches.map((b) => ({ id: b.id, label: `${p.name} · ${b.name}`, fee: b.fee })));
  const addBatch = (id: string) => {
    const b = batches.find((x) => String(x.id) === id);
    if (!b) return;
    // Reuse a single blank starter row rather than leaving an empty line above the new one.
    setItems((list) => {
      const blank = list.length === 1 && !list[0]!.name && !list[0]!.price;
      const row = newItem({ name: b.label, price: String(b.fee) });
      return blank ? [row] : [...list, row];
    });
    setBatchPick("");
  };

  const itemErr = (key: string, field: string) => err(`item_${sent.indexOf(key)}_${field}`);
  // The summary's links go by id, which is the line's position now (a line may have been removed since the save).
  const summary = state.fieldErrors && {
    ...state,
    fieldErrors: Object.fromEntries(
      Object.entries(state.fieldErrors).flatMap(([name, message]) => {
        const at = name.match(/^item_(\d+)_(.+)$/);
        if (!at) return [[name, message]];
        const now = items.findIndex((it) => it.key === sent[Number(at[1])]);
        return now < 0 ? [] : [[`item_${now}_${at[2]}`, message]];
      }),
    ),
  };
  const itemErrors = (key: string) => ["name", "sku", "qty", "price", "discount", "tax"].map((k) => itemErr(key, k)).filter(Boolean) as string[];

  return (
    <form
      ref={ref}
      action={formAction}
      onSubmit={(e) => {
        setSent(items.map((it) => it.key));
        submit(e);
      }}
      className="space-y-4"
      noValidate
    >
      <ErrorSummary state={summary ?? state} />
      {version && <VersionField value={version} />}
      <input type="hidden" name="learner_id" value={kind === "learner" ? (learner?.id ?? "") : ""} />
      <input type="hidden" name="lead_id" value={initial.lead_id} />
      <input type="hidden" name="items_json" value={JSON.stringify(items.map((it) => ({ sku: it.sku, name: it.name, quantity: it.quantity, price: it.price, discountKind: it.discountKind, discountValue: it.discountValue, taxPercent: it.taxPercent })))} />

      <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_300px]">
        <div className="min-w-0 space-y-4">
          <Card>
            <CardTitle className="mb-3">Quote</CardTitle>
            <div className="grid gap-4 md:grid-cols-2">
              <Field label="Subject" htmlFor="subject" required error={err("subject")} className="md:col-span-2">
                <Input id="subject" name="subject" defaultValue={v("subject")} maxLength={200} aria-required aria-invalid={err("subject") ? true : undefined} aria-describedby={err("subject") ? "subject-error" : undefined} placeholder="e.g. Full stack program, January batch" />
              </Field>
              <Field label="Valid until" htmlFor="expired_at" error={err("expired_at")}>
                <DateInput key={echoKey(state, "expired_at")} id="expired_at" name="expired_at" defaultValue={v("expired_at") || (!state.values && defaultValidDays ? istDate(defaultValidDays) : "")} aria-invalid={err("expired_at") ? true : undefined} />
              </Field>
              {canPickOwner && (
                <Field label="Counsellor" htmlFor="owner_id" error={err("owner_id")}>
                  <Select key={echoKey(state, "owner_id")} id="owner_id" name="owner_id" defaultValue={v("owner_id")}>
                    {/* The Super Admin can't be a counsellor: a quote still with them needs someone else chosen; a new one of theirs starts unassigned. */}
                    {ownerBarred ? <option value="">Choose counsellor</option> : currentOwner === undefined ? <option value="">{meId === undefined || canPick(options.counsellors, meId) ? "Me" : "Unassigned"}</option> : currentOwner === null && <option value="">Unassigned</option>}
                    {currentOwner && !options.counsellors.some((u) => u.id === currentOwner.id) && <option value={currentOwner.id}>{currentOwner.name} (disabled)</option>}
                    {options.counsellors.map((u) => (
                      <option key={u.id} value={u.id}>{u.name}</option>
                    ))}
                  </Select>
                </Field>
              )}
              <Field label="Description" htmlFor="description" error={err("description")} className="md:col-span-2" hint="Shown on the quote, for example what the fee includes.">
                <Textarea id="description" name="description" defaultValue={v("description")} maxLength={2000} />
              </Field>
            </div>
          </Card>

          <Card>
            <CardTitle className="mb-3">Bill to</CardTitle>
            <div className="grid gap-4 md:grid-cols-2">
              <Field label="Quote for" htmlFor="recipient_kind" className="md:col-span-2" hint="Quotes can go to a learner, a college or institute, a vendor, or anyone else (workshops, sessions, programs).">
                <Select id="recipient_kind" name="recipient_kind" value={kind} onChange={(e) => setKind(e.target.value)}>
                  <option value="learner">Learner</option>
                  <option value="college">College / institute</option>
                  <option value="vendor">Vendor / company</option>
                  <option value="other">Other</option>
                </Select>
              </Field>
              {kind === "learner" ? (
                <Field label="Learner" htmlFor="learner_search" required error={err("learner_search")} className="md:col-span-2">
                  <LearnerPicker
                    value={learner}
                    error={err("learner_search")}
                    onChange={(l) => {
                      setLearner(l);
                      if (l && !city && l.city) setCity(l.city);
                    }}
                  />
                </Field>
              ) : (
                <>
                  <Field label={kind === "college" ? "College / institute name" : kind === "vendor" ? "Vendor / company name" : "Name"} htmlFor="recipient_name" required error={err("recipient_name")}>
                    <Input id="recipient_name" name="recipient_name" defaultValue={v("recipient_name")} maxLength={200} aria-invalid={err("recipient_name") ? true : undefined} />
                  </Field>
                  <Field label="Contact person, phone or email" htmlFor="recipient_contact" error={err("recipient_contact")}>
                    <Input id="recipient_contact" name="recipient_contact" defaultValue={v("recipient_contact")} maxLength={200} />
                  </Field>
                </>
              )}
              <Field label="Address" htmlFor="bill_address" error={err("bill_address")} className="md:col-span-2">
                <Input id="bill_address" name="bill_address" defaultValue={v("bill_address")} maxLength={2000} />
              </Field>
              <Field label="City" htmlFor="bill_city" error={err("bill_city")}>
                <Input id="bill_city" name="bill_city" value={city} onChange={(e) => setCity(e.target.value)} maxLength={200} />
              </Field>
              <Field label="State" htmlFor="bill_state" error={err("bill_state")}>
                <Input id="bill_state" name="bill_state" defaultValue={v("bill_state")} maxLength={200} />
              </Field>
              <Field label="Postcode" htmlFor="bill_postcode" error={err("bill_postcode")}>
                <Input id="bill_postcode" name="bill_postcode" defaultValue={v("bill_postcode")} maxLength={200} inputMode="numeric" />
              </Field>
              <Field label="Country" htmlFor="bill_country" error={err("bill_country")}>
                <Input id="bill_country" name="bill_country" defaultValue={state.values ? v("bill_country") : v("bill_country") || "India"} maxLength={200} />
              </Field>
            </div>
          </Card>

          <Card>
            <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
              <CardTitle>Items</CardTitle>
              <div className="flex flex-wrap items-center gap-2">
                {batches.length > 0 && (
                  <Select aria-label="Add a program batch as an item" value={batchPick} onChange={(e) => addBatch(e.target.value)} className="h-9 w-56 text-sm">
                    <option value="">Add a program batch…</option>
                    {batches.map((b) => (
                      <option key={b.id} value={b.id}>{b.label} ({formatMoney(b.fee)})</option>
                    ))}
                  </Select>
                )}
                <Button type="button" variant="secondary" size="sm" onClick={() => setItems((l) => [...l, newItem()])} disabled={items.length >= 50}>
                  <Plus size={14} aria-hidden /> Add item
                </Button>
              </div>
            </div>
            {err("items") && <p role="alert" className="mb-3 text-sm font-medium text-danger">{err("items")}</p>}

            <ol className="space-y-3">
              {items.map((it, i) => {
                const line = calcLine({ quantity: Math.floor(num(it.quantity)), price: num(it.price), discountKind: it.discountKind, discountValue: num(it.discountValue), taxPercent: num(it.taxPercent) });
                const errs = itemErrors(it.key);
                return (
                  <li key={it.key} className="rounded-xl border border-border p-3">
                    <div className="grid gap-3 md:grid-cols-12">
                      <Field label={`Item ${i + 1}`} htmlFor={`item_${i}_name`} required className="md:col-span-5">
                        <Input id={`item_${i}_name`} value={it.name} onChange={(e) => patch(it.key, { name: e.target.value })} maxLength={200} aria-invalid={itemErr(it.key, "name") ? true : undefined} />
                      </Field>
                      <Field label="SKU" htmlFor={`item_${i}_sku`} className="md:col-span-3">
                        <Input id={`item_${i}_sku`} value={it.sku} onChange={(e) => patch(it.key, { sku: e.target.value })} maxLength={60} aria-invalid={itemErr(it.key, "sku") ? true : undefined} />
                      </Field>
                      <Field label="Quantity" htmlFor={`item_${i}_qty`} className="md:col-span-2">
                        <Input id={`item_${i}_qty`} type="number" inputMode="numeric" min="1" step="1" value={it.quantity} onChange={(e) => patch(it.key, { quantity: e.target.value })} aria-invalid={itemErr(it.key, "qty") ? true : undefined} />
                      </Field>
                      <Field label="Price (₹)" htmlFor={`item_${i}_price`} className="md:col-span-2">
                        <Input id={`item_${i}_price`} type="number" inputMode="decimal" min="0" step="any" value={it.price} onChange={(e) => patch(it.key, { price: e.target.value })} aria-invalid={itemErr(it.key, "price") ? true : undefined} />
                      </Field>

                      <div className="grid grid-cols-[1fr_1fr] gap-2 md:col-span-4">
                        <Field label="Discount" htmlFor={`item_${i}_dkind`}>
                          <Select id={`item_${i}_dkind`} value={it.discountKind} onChange={(e) => patch(it.key, { discountKind: e.target.value as DiscountKind })}>
                            <option value="percent">Percent (%)</option>
                            <option value="amount">Amount (₹)</option>
                          </Select>
                        </Field>
                        <Field label={it.discountKind === "percent" ? "Percent off" : "Amount off"} htmlFor={`item_${i}_discount`}>
                          <Input id={`item_${i}_discount`} type="number" inputMode="decimal" min="0" step="any" value={it.discountValue} onChange={(e) => patch(it.key, { discountValue: e.target.value })} aria-invalid={itemErr(it.key, "discount") ? true : undefined} />
                        </Field>
                      </div>
                      <Field label="Tax (%)" htmlFor={`item_${i}_tax`} className="md:col-span-2">
                        <Input id={`item_${i}_tax`} type="number" inputMode="decimal" min="0" max="100" step="any" value={it.taxPercent} onChange={(e) => patch(it.key, { taxPercent: e.target.value })} aria-invalid={itemErr(it.key, "tax") ? true : undefined} placeholder="0" />
                      </Field>
                      <div className="flex items-end justify-between gap-3 md:col-span-6">
                        <div>
                          <p className="text-sm font-semibold">Line total</p>
                          <p className="text-lg font-extrabold tabular-nums text-brand" aria-live="polite">{formatMoney(line.total)}</p>
                        </div>
                        <Button type="button" variant="ghost" size="sm" onClick={() => setItems((l) => (l.length > 1 ? l.filter((x) => x.key !== it.key) : [newItem()]))} aria-label={`Remove item ${i + 1}`}>
                          <Trash2 size={14} aria-hidden /> Remove
                        </Button>
                      </div>
                    </div>
                    {errs.length > 0 && (
                      <ul role="alert" className="mt-2 list-disc space-y-0.5 pl-5 text-xs font-medium text-danger">
                        {errs.map((m) => (
                          <li key={m}>{m}</li>
                        ))}
                      </ul>
                    )}
                  </li>
                );
              })}
            </ol>
          </Card>
        </div>

        <aside aria-label="Quote totals" className="xl:sticky xl:top-20">
          <Card>
            <CardTitle className="mb-3">Totals</CardTitle>
            <dl className="space-y-2 text-sm">
              <div className="flex justify-between gap-3">
                <dt className="text-muted-foreground">Sub total</dt>
                <dd className="font-medium tabular-nums">{formatMoney(totals.subTotal)}</dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt className="text-muted-foreground">Discount</dt>
                <dd className="font-medium tabular-nums">{totals.discountAmount > 0 ? `− ${formatMoney(totals.discountAmount)}` : "None"}</dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt className="text-muted-foreground">Tax</dt>
                <dd className="font-medium tabular-nums">{formatMoney(totals.taxAmount)}</dd>
              </div>
              <div className="flex items-center justify-between gap-3">
                <dt className="text-muted-foreground"><label htmlFor="adjustment">Adjustment</label></dt>
                <dd>
                  <Input id="adjustment" name="adjustment" type="number" inputMode="decimal" step="any" value={adjustment} onChange={(e) => setAdjustment(e.target.value)} className="h-9 w-28 text-right" placeholder="0" aria-invalid={err("adjustment") ? true : undefined} />
                </dd>
              </div>
              {err("adjustment") && <p role="alert" className="text-xs font-medium text-danger">{err("adjustment")}</p>}
              <div className="flex items-baseline justify-between gap-3 border-t border-border pt-3">
                <dt className="font-bold">Grand total</dt>
                <dd className="text-xl font-extrabold tabular-nums text-brand" aria-live="polite">{formatMoney(totals.grandTotal)}</dd>
              </div>
            </dl>
            <p className="mt-3 text-xs text-muted-foreground">Tax is worked on the amount after the discount. Use a negative adjustment to reduce the total, for example a rounding off.</p>
          </Card>
        </aside>
      </div>

      <ActionBar pending={pending} submitLabel={submitLabel} cancelHref={cancelHref} dirty={dirty} />
    </form>
  );
}
