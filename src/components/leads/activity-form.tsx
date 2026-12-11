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
export type Title = { name: string; forNote: boolean; forTask: boolean };
/** What an edit starts from: the saved kind, day (yyyy-mm-dd), title and details. */
export type ActivityInitial = { typeId: number | null; startsAt: string; title: string; comment: string };

/** Log a note or plan a follow-up. The kinds come from Settings; a kind "with a date" asks when it is planned. */
export function ActivityForm(props: React.ComponentProps<typeof ActivityFormBody>) {
  const { bfcacheId } = useRouter();
  return <ActivityFormBody key={bfcacheId} {...props} />;
}

function ActivityFormBody({ action, types, titles = [], saved, initial, submit }: { action: (state: FormState, form: FormData) => Promise<FormState>; types: Kind[]; /** The Settings list of titles; each is offered on notes, tasks or both. None ticked for the kind: no title is asked. */ titles?: Title[]; saved?: string; initial?: ActivityInitial; submit?: string }) {
  // The toast is raised as the answer arrives: the save may take this form off the page before an effect could.
  const [state, formAction, pending] = useFormAction<FormState>(async (prev, form) => {
    const result = await action(prev, form);
    if (!result.error && !result.fieldErrors) toast.success(saved ?? (types.find((t) => String(t.id) === form.get("type_id"))?.hasDate ? "Task added" : "Note saved"));
    return result;
  });
  const uid = useId(); // several forms (add, edit) sit on one page: their ids must not clash
  // A note (a kind without a date) is what the form opens on.
  const [typeId, setTypeId] = useState(String((types.find((t) => t.id === initial?.typeId) ?? types.find((t) => !t.hasDate) ?? types[0])?.id ?? ""));
  const planned = types.find((t) => String(t.id) === typeId)?.hasDate ?? false;
  const listed = titles.filter((t) => (planned ? t.forTask : t.forNote)).map((t) => t.name);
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
    closeSheet?.();
  }, [state, closeSheet]);

  // The add popup opens on a note every time, whatever was last picked in it.
  const adding = !initial;
  const first = String((types.find((t) => !t.hasDate) ?? types[0])?.id ?? "");
  useEffect(() => {
    const dialog = ref.current?.closest("dialog");
    if (!dialog || !adding) return;
    const back = () => setTypeId(first);
    dialog.addEventListener("close", back);
    return () => dialog.removeEventListener("close", back);
  }, [adding, first]);

  if (types.length === 0) return <p className="text-sm text-muted-foreground">No activity kinds are set up. Add them under Settings → Lead sources &amp; activity types.</p>;

  return (
    <form ref={ref} action={formAction} onSubmit={keepValues(formAction)} className="grid gap-3 md:grid-cols-2" noValidate>
      <div className="md:col-span-2 empty:hidden"><ErrorSummary state={state} /></div>
      {/* A single kind (a note, or the only dated kind) needs no choosing. */}
      {types.length > 1 ? (
        <Field label="What" htmlFor={`${uid}-type`} error={state.fieldErrors?.type_id}>
          <Select id={`${uid}-type`} name="type_id" searchable={false} value={typeId} onChange={(e) => setTypeId(e.target.value)}>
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
      {listed.length > 0 && (
        <Field label="Title" htmlFor={`${uid}-title`} required error={state.fieldErrors?.title} className="md:col-span-2">
          {/* Keyed: switching between note and task starts over with that kind's titles, and a saved title is the one shown next time. */}
          <Select key={`${planned}:${chosenTitle}`} id={`${uid}-title`} name="title" defaultValue={chosenTitle} aria-invalid={state.fieldErrors?.title ? true : undefined}>
            <option value="">Choose a title…</option>
            {/* A title the list no longer has stays choosable on the entry that already uses it. */}
            {[...(initial?.title && !listed.includes(initial.title) ? [initial.title] : []), ...listed].map((t) => <option key={t} value={t}>{t}</option>)}
          </Select>
        </Field>
      )}
      <Field label="Description" htmlFor={`${uid}-comment`} required error={state.fieldErrors?.comment} className="md:col-span-2">
        <Textarea id={`${uid}-comment`} name="comment" rows={planned ? 4 : 10} maxLength={2000} defaultValue={state.values?.comment ?? initial?.comment ?? ""} aria-invalid={state.fieldErrors?.comment ? true : undefined} />
      </Field>
      <div className="flex justify-end gap-2 md:col-span-2">
        {closeSheet && <Button type="button" variant="secondary" onClick={closeSheet}>Cancel</Button>}
        <Button type="submit" disabled={pending} aria-busy={pending}>{pending ? "Saving…" : submit ?? (planned ? "Save task" : "Save note")}</Button>
      </div>
    </form>
  );
}
