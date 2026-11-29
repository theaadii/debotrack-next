"use client";

import Link from "next/link";
import { useActionState, useEffect, useSyncExternalStore } from "react";
import { resetPasswordAction, type ResetState } from "../actions";
import { Button } from "@/components/ui/button";
import { ErrorSummary } from "@/components/form-chrome";
import { Field, Input } from "@/components/ui/field";

function onHashChange(cb: () => void) {
  window.addEventListener("hashchange", cb);
  return () => window.removeEventListener("hashchange", cb);
}

/** Supabase's e-mail link lands here with the one-time token in the #fragment, which only the browser can see. */
export function ResetForm() {
  // The #fragment only exists in the browser: undefined while server-rendering, then the token (or null).
  const hash = useSyncExternalStore(onHashChange, () => window.location.hash, () => undefined);
  const params = hash === undefined ? undefined : new URLSearchParams(hash.slice(1));
  const token = params === undefined ? undefined : params.get("type") === "recovery" ? params.get("access_token") : null;
  const [state, action, pending] = useActionState<ResetState, FormData>(resetPasswordAction, {});

  // Keep the token until it has been used, so a reload or a failed attempt doesn't lose it; then drop it from the address bar.
  useEffect(() => {
    if (state.done) history.replaceState(null, "", window.location.pathname);
  }, [state.done]);

  if (token === undefined) return null;
  if (!token || state.done) {
    return (
      <div className="space-y-4">
        <p role="status" className="rounded-lg border border-border bg-muted px-3 py-2 text-sm">
          {state.done ? "Password changed. You can sign in now." : "This reset link is invalid or has expired. Ask for a new one."}
        </p>
        <Link href={state.done ? "/login" : "/forgot-password"} className="block text-center text-sm font-medium hover:underline">
          {state.done ? "Go to sign in" : "Send a new link"}
        </Link>
      </div>
    );
  }
  return (
    <form action={action} className="space-y-4" noValidate>
      <ErrorSummary state={state} />
      <input type="hidden" name="token" value={token} />
      <Field label="New password" htmlFor="password" error={state.fieldErrors?.password} hint="At least 10 characters, with upper-case, lower-case and a number.">
        <Input id="password" name="password" type="password" autoComplete="new-password" required autoFocus aria-invalid={state.fieldErrors?.password ? true : undefined} aria-describedby={state.fieldErrors?.password ? "password-error" : "password-hint"} />
      </Field>
      <Field label="Confirm password" htmlFor="confirm" error={state.fieldErrors?.confirm}>
        <Input id="confirm" name="confirm" type="password" autoComplete="new-password" required aria-invalid={state.fieldErrors?.confirm ? true : undefined} aria-describedby={state.fieldErrors?.confirm ? "confirm-error" : undefined} />
      </Field>
      <Button type="submit" className="w-full" disabled={pending}>{pending ? "Saving…" : "Set password"}</Button>
    </form>
  );
}
