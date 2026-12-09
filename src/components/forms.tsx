"use client";

import { createContext, useContext, useRef } from "react";
import { useRouter } from "next/navigation";
import { ActionBar, ErrorSummary, keepValues, useFormBehaviour } from "@/components/form-chrome";
import { DuplicateDialog } from "@/components/learners/duplicate-dialog";
import { Field, Input, Select, Textarea } from "@/components/ui/field";
import { DateInput } from "@/components/ui/date-input";
import { useFormAction } from "@/lib/form-action";
import type { FormState } from "@/lib/form-state";

const Ctx = createContext<FormState>({});
/** For hand-built forms (not ActionForm): lets TextField / SelectField inside show their echoed value and error. */
export const FormStateProvider = Ctx.Provider;

/**
 * A form wired to a server action. Child fields (TextField, SelectField…) pick up their error and the
 * value to keep on screen from the action's result, so pages can stay server components.
 *
 * Routes stay mounted when you leave them (cacheComponents), so the form is keyed on the visit: opening the page again
 * starts clean, while Back / Forward keeps what was there.
 */
export function ActionForm(props: ActionFormProps) {
  const { bfcacheId } = useRouter();
  return <ActionFormBody key={bfcacheId} {...props} />;
}

type ActionFormProps = {
  action: (state: FormState, form: FormData) => Promise<FormState>;
  children: React.ReactNode;
  submitLabel?: string;
  cancelHref?: string;
  className?: string;
  danger?: boolean;
  /** Empty the form after every save (passwords). */
  resetOnSubmit?: boolean;
};

function ActionFormBody({ action, children, submitLabel = "Save", cancelHref, className, danger, resetOnSubmit }: ActionFormProps) {
  const [state, formAction, pending] = useFormAction<FormState>(action);
  const ref = useRef<HTMLFormElement>(null);
  const dirty = useFormBehaviour(ref, state, pending);
  return (
    <Ctx.Provider value={state}>
      <form ref={ref} action={formAction} onSubmit={resetOnSubmit ? undefined : keepValues(formAction)} className={className ?? "space-y-4"} noValidate>
        <ErrorSummary state={state} />
        {children}
        <ActionBar pending={pending} submitLabel={submitLabel} cancelHref={cancelHref} danger={danger} dirty={dirty} inCard />
      </form>
      <DuplicateDialog state={state} formRef={ref} action={formAction} />
    </Ctx.Provider>
  );
}

export function FormGrid({ children }: { children: React.ReactNode }) {
  return <div className="grid gap-4 md:grid-cols-2">{children}</div>;
}

type Common = { name: string; label: string; required?: boolean; hint?: string; className?: string; defaultValue?: string | number | null };

function describedBy(name: string, error?: string, hint?: string) {
  return error ? `${name}-error` : hint ? `${name}-hint` : undefined;
}

/**
 * React doesn't re-apply a changed defaultValue to a <select> or a checkbox, and a form that does reset (no JavaScript
 * yet, or resetOnSubmit) snaps them back to their first value. Keying them on the echoed value remounts them with it.
 * It changes only when a save comes back, never while typing or picking, so focus isn't lost.
 */
export function echoKey(state: FormState, name: string) {
  return state.values ? `echo:${state.values[name] ?? ""}` : "init";
}

function useField(name: string, defaultValue: Common["defaultValue"]) {
  const state = useContext(Ctx);
  return { value: String(state.values?.[name] ?? defaultValue ?? ""), error: state.fieldErrors?.[name], key: echoKey(state, name) };
}

export function TextField({
  name, label, required, hint, className, defaultValue, type = "text", ...rest
}: Common & Omit<React.InputHTMLAttributes<HTMLInputElement>, "name" | "defaultValue">) {
  const { value, error } = useField(name, defaultValue);
  return (
    <Field label={label} htmlFor={name} required={required} hint={hint} error={error} className={className}>
      <Input id={name} name={name} type={type} defaultValue={value} autoComplete="off" maxLength={type === "text" || type === "tel" || type === "email" ? 200 : undefined} aria-required={required || undefined} aria-invalid={error ? true : undefined} aria-describedby={describedBy(name, error, hint)} {...rest} />
    </Field>
  );
}

export function SelectField({
  name, label, required, hint, className, defaultValue, options, emptyLabel = "None", ...rest
}: Common & { options: { value: string | number; label: string }[]; emptyLabel?: string | null } & Omit<React.ComponentProps<typeof Select>, "name" | "defaultValue">) {
  const { value, error, key } = useField(name, defaultValue);
  return (
    <Field label={label} htmlFor={name} required={required} hint={hint} error={error} className={className}>
      <Select key={key} id={name} name={name} defaultValue={value} aria-required={required || undefined} aria-invalid={error ? true : undefined} aria-describedby={describedBy(name, error, hint)} {...rest}>
        {emptyLabel !== null && <option value="">{emptyLabel}</option>}
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </Select>
    </Field>
  );
}

/** A date picked from the calendar; posts yyyy-mm-dd, shows dd-mm-yyyy. */
export function DateField({ name, label, required, hint, className, defaultValue }: Common) {
  const { value, error, key } = useField(name, defaultValue);
  return (
    <Field label={label} htmlFor={name} required={required} hint={hint} error={error} className={className}>
      <DateInput key={key} id={name} name={name} defaultValue={value} aria-invalid={error ? true : undefined} aria-describedby={describedBy(name, error, hint)} />
    </Field>
  );
}

/** A tick box that keeps what was submitted after a failed save (an unticked box isn't sent, so "absent" = unticked). */
export function CheckboxField({ name, label, defaultChecked = false, className }: { name: string; label: string; defaultChecked?: boolean; className?: string }) {
  const state = useContext(Ctx);
  const checked = state.values ? state.values[name] === "on" : defaultChecked;
  return (
    <label className={className ?? "flex items-center gap-2 text-sm font-semibold"}>
      <input key={echoKey(state, name)} type="checkbox" name={name} defaultChecked={checked} className="h-4 w-4 accent-[var(--brand)]" />
      {label}
    </label>
  );
}

export function AreaField({ name, label, required, hint, className, defaultValue, ...rest }: Common & Omit<React.TextareaHTMLAttributes<HTMLTextAreaElement>, "name" | "defaultValue">) {
  const { value, error } = useField(name, defaultValue);
  return (
    <Field label={label} htmlFor={name} required={required} hint={hint} error={error} className={className}>
      <Textarea id={name} name={name} defaultValue={value} maxLength={2000} aria-invalid={error ? true : undefined} aria-describedby={describedBy(name, error, hint)} {...rest} />
    </Field>
  );
}
