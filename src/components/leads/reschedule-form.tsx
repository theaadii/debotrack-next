"use client";

import { useEffect, useId, useRef } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { ErrorSummary, keepValues } from "@/components/form-chrome";
import { DateInput, shown } from "@/components/ui/date-input";
import { Field, Input } from "@/components/ui/field";
import { useCloseSheet } from "@/components/ui/sheet";
import { useFormAction } from "@/lib/form-action";
import type { FormState } from "@/lib/form-state";

/** Move one open follow-up to another day (the same entry, not a new one). `current`: its day, yyyy-mm-dd. */
export function RescheduleForm(props: React.ComponentProps<typeof RescheduleFormBody>) {
  const { bfcacheId } = useRouter();
  return <RescheduleFormBody key={bfcacheId} {...props} />;
}

function RescheduleFormBody({ action, current }: { action: (state: FormState, form: FormData) => Promise<FormState>; current: string }) {
  const [state, formAction, pending] = useFormAction<FormState>(action);
  const uid = useId();
  const handled = useRef(state);
  const closeSheet = useCloseSheet();

  // An empty answer means it was saved: say so once and close the popup.
  useEffect(() => {
    if (state === handled.current) return;
    handled.current = state;
    if (state.error || state.fieldErrors) return;
    toast.success("Follow-up rescheduled");
    closeSheet?.();
  }, [state, closeSheet]);

  return (
    <form action={formAction} onSubmit={keepValues(formAction)} className="grid gap-3" noValidate>
      <div className="empty:hidden"><ErrorSummary state={state} /></div>
      <p className="text-sm text-muted-foreground">Currently planned for <span className="font-semibold tabular-nums text-foreground">{shown(current)}</span></p>
      <Field label="New date" htmlFor={`${uid}-when`} required error={state.fieldErrors?.starts_at}>
        <DateInput key={state.values?.starts_at ?? current} id={`${uid}-when`} name="starts_at" defaultValue={state.values?.starts_at ?? current} clearable={false} aria-invalid={state.fieldErrors?.starts_at ? true : undefined} />
      </Field>
      <Field label="Reason (optional)" htmlFor={`${uid}-reason`} error={state.fieldErrors?.reason}>
        <Input id={`${uid}-reason`} name="reason" maxLength={200} defaultValue={state.values?.reason ?? ""} placeholder="e.g. Asked to call after the exams" aria-invalid={state.fieldErrors?.reason ? true : undefined} />
      </Field>
      <div className="flex justify-end gap-2">
        {closeSheet && <Button type="button" variant="secondary" onClick={closeSheet}>Cancel</Button>}
        <Button type="submit" disabled={pending} aria-busy={pending}>{pending ? "Saving…" : "Reschedule"}</Button>
      </div>
    </form>
  );
}
