"use client";

import { useActionState } from "react";
import { firstPasswordAction, type ResetState } from "../actions";
import { Button } from "@/components/ui/button";
import { ErrorSummary } from "@/components/form-chrome";
import { Field, Input } from "@/components/ui/field";

export function ChangeForm() {
  const [state, action, pending] = useActionState<ResetState, FormData>(firstPasswordAction, {});
  const err = state.fieldErrors ?? {};
  return (
    <>
    <form action={action} className="space-y-4" noValidate>
      <ErrorSummary state={state} />
      <Field label="Password you were sent" htmlFor="current" error={err.current}>
        <Input id="current" name="current" type="password" autoComplete="current-password" required autoFocus aria-invalid={err.current ? true : undefined} aria-describedby={err.current ? "current-error" : undefined} />
      </Field>
      <Field label="New password" htmlFor="password" error={err.password} hint="At least 10 characters, with upper-case, lower-case and a number.">
        <Input id="password" name="password" type="password" autoComplete="new-password" required aria-invalid={err.password ? true : undefined} aria-describedby={err.password ? "password-error" : "password-hint"} />
      </Field>
      <Field label="Confirm new password" htmlFor="confirm" error={err.confirm}>
        <Input id="confirm" name="confirm" type="password" autoComplete="new-password" required aria-invalid={err.confirm ? true : undefined} aria-describedby={err.confirm ? "confirm-error" : undefined} />
      </Field>
      <Button type="submit" className="w-full" disabled={pending} aria-busy={pending}>{pending ? "Saving…" : "Set password and continue"}</Button>
    </form>
    {/* Signing out is a plain POST (see app/logout), so it is a form of its own. */}
    <form action="/logout" method="post" className="mt-4 text-center">
      <button type="submit" className="text-sm font-medium hover:underline">Sign out</button>
    </form>
    </>
  );
}
