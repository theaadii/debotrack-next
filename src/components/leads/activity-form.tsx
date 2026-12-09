"use client";

import { useEffect, useId, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { ErrorSummary, keepValues } from "@/components/form-chrome";
import { Field, Select, Textarea } from "@/components/ui/field";
import { useCloseSheet } from "@/components/ui/sheet";
import { useFormAction } from "@/lib/form-action";
import type { FormState } from "@/lib/form-state";
import { DateInput } from "@/components/ui/date-input";

type Kind = { id: number; name: string; hasDate: boolean };
/** What an edit starts from: the saved kind, day (yyyy-mm-dd), title and details. */
export type ActivityInitial = { typeId: number | null; startsAt: string; title: string; comment: string };

/** Log a note or plan a follow-up. The kinds come from Settings; a kind "with a date" asks when it is planned. */
export function ActivityForm(props: React.ComponentProps<typeof ActivityFormBody>) {
  const { bfcacheId } = useRouter();
  return <ActivityFormBody key={bfcacheId} {...props} />;
}

function ActivityFormBody({ action, types, titles = [], saved = "Saved to the activity log.", initial, submit }: { action: (state: FormState, form: FormData) => Promise<FormState>; types: Kind[]; /** The Settings list of follow-up titles to pick from; empty: no title is asked. */ titles?: string[]; saved?: string; initial?: ActivityInitial; submit?: string }) {
  const [state, formAction, pending] = useFormAction<FormState>(action);
  const uid = useId(); // several forms (add, edit) sit on one page: their ids must not clash
  const [typeId, setTypeId] = useState(String((types.find((t) => t.id === initial?.typeId) ?? types[0])?.id ?? ""));
  const planned = types.find((t) => String(t.id) === typeId)?.hasDate ?? false;
  const chosenTitle = state.values?.title ?? initial?.title ?? "";
  const handled = useRef(state);
  const closeSheet = useCloseSheet();
  const ref = useRef<HTMLFormElement>(null);

  // The action answers with an empty state when the activity was saved: say so once, and close the popup (the log updates too).
  useEffect(() => {
    if (state === handled.current) return;
    handled.current = state;
    if (state.error || state.fieldErrors) return;
    ref.current?.reset();
    toast.success(saved);
    closeSheet?.();
  }, [state, closeSheet, saved]);

  if (types.length === 0) return <p className="text-sm text-muted-foreground">No activity kinds are set up. Add them under Settings → Lead sources &amp; activity types.</p>;

  return (
    <form ref={ref} action={formAction} onSubmit={keepValues(formAction)} className="grid gap-3 md:grid-cols-2" noValidate>
      <div className="md:col-span-2 empty:hidden"><ErrorSummary state={state} /></div>
      {/* A single kind (a note, or the only dated kind) needs no choosing. */}
      {types.length > 1 ? (
        <Field label="What" htmlFor={`${uid}-type`} error={state.fieldErrors?.type_id}>
          <Select id={`${uid}-type`} name="type_id" value={typeId} onChange={(e) => setTypeId(e.target.value)}>
            {types.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
          </Select>
        </Field>
      ) : (
        <input type="hidden" name="type_id" value={typeId} />
      )}
      {planned && (
        <Field label="On" htmlFor={`${uid}-when`} required error={state.fieldErrors?.starts_at}>
          <DateInput key={state.values?.starts_at ?? initial?.startsAt ?? "init"} id={`${uid}-when`} name="starts_at" defaultValue={state.values?.starts_at ?? initial?.startsAt ?? ""} clearable={false} aria-invalid={state.fieldErrors?.starts_at ? true : undefined} />
        </Field>
      )}
      {planned && titles.length > 0 && (
        <Field label="Title" htmlFor={`${uid}-title`} required error={state.fieldErrors?.title} className="md:col-span-2">
          <Select id={`${uid}-title`} name="title" defaultValue={chosenTitle} aria-invalid={state.fieldErrors?.title ? true : undefined}>
            <option value="">Choose a title…</option>
            {/* A title the list no longer has stays choosable on the follow-up that already uses it. */}
            {[...(initial?.title && !titles.includes(initial.title) ? [initial.title] : []), ...titles].map((t) => <option key={t} value={t}>{t}</option>)}
          </Select>
        </Field>
      )}
      <Field label={planned ? "Details (optional)" : "Note"} htmlFor={`${uid}-comment`} required={!planned} error={state.fieldErrors?.comment} className="md:col-span-2">
        <Textarea id={`${uid}-comment`} name="comment" className="min-h-24" maxLength={2000} defaultValue={state.values?.comment ?? initial?.comment ?? ""} aria-invalid={state.fieldErrors?.comment ? true : undefined} />
      </Field>
      <div className="flex justify-end gap-2 md:col-span-2">
        {closeSheet && <Button type="button" variant="secondary" onClick={closeSheet}>Cancel</Button>}
        <Button type="submit" disabled={pending} aria-busy={pending}>{pending ? "Saving…" : submit ?? (planned ? "Plan it" : "Save note")}</Button>
      </div>
    </form>
  );
}
