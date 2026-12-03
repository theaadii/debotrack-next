"use client";

import { useActionState } from "react";
import { unstable_rethrow } from "next/navigation";
import { echo } from "@/lib/form-state";

export const SAVE_FAILED = "That didn't go through: the connection or the server failed. Check your connection, and check whether it was saved before trying again.";

/**
 * useActionState for a form wired to a server action. A dropped connection or a server error comes back as a message on
 * the form, with what was typed, instead of replacing the page with the error screen.
 */
export function useFormAction<S extends { error?: string }>(action: (state: S, form: FormData) => Promise<S>) {
  return useActionState<S, FormData>(async (state, form) => {
    try {
      return await action(state as S, form);
    } catch (e) {
      unstable_rethrow(e); // redirect() and notFound() must carry on
      return { error: SAVE_FAILED, values: echo(form) } as { error: string } as S;
    }
  }, {} as Awaited<S>);
}

/** The same for an action called from a button: the failure comes back as a refusal. */
export async function safely<R extends { ok: boolean; error?: string }>(call: () => Promise<R>): Promise<R> {
  try {
    return await call();
  } catch (e) {
    unstable_rethrow(e);
    return { ok: false, error: SAVE_FAILED } as R;
  }
}
