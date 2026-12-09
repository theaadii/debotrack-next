"use client";

import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/field";

type Ask = {
  title: string;
  message?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  danger?: boolean;
  /** Ask for text too (e.g. why a lead was lost); the answer must not be empty. */
  input?: { label: string; maxLength?: number };
};
type Pending = Ask & { resolve: (answer: string | null) => void };

let show: ((p: Pending) => void) | null = null;

/** The app's own "Are you sure?" box instead of the browser's. Resolves true when confirmed. */
export function confirmDialog(ask: Ask): Promise<boolean> {
  return ask2(ask).then((a) => a !== null);
}

/** "Leave without saving?" for a form with unsaved changes. */
export const confirmLeave = () =>
  confirmDialog({ title: "Leave without saving?", message: "What you typed will be lost.", confirmLabel: "Leave", cancelLabel: "Keep editing", danger: true });

/** Like confirmDialog, but with a required text box: resolves to the trimmed text, or null when cancelled. */
export function promptDialog(ask: Ask & { input: NonNullable<Ask["input"]> }): Promise<string | null> {
  return ask2(ask);
}

function ask2(ask: Ask): Promise<string | null> {
  return new Promise((resolve) => {
    if (show) show({ ...ask, resolve });
    else resolve(null); // the host isn't mounted (never expected): treat as cancelled, never act unasked
  });
}

/** Mounted once in the root layout; shows whichever dialog was asked for last. */
export function ConfirmHost() {
  const dialog = useRef<HTMLDialogElement>(null);
  const downOnBackdrop = useRef(false);
  const [p, setP] = useState<Pending | null>(null);
  const [text, setText] = useState("");
  const [error, setError] = useState(false);

  useEffect(() => {
    show = (next) => {
      setP((prev) => {
        prev?.resolve(null);
        return next;
      });
      setText("");
      setError(false);
    };
    // Back / Forward while the box is open: the thing it asked about is gone, so it counts as cancelled.
    const leave = () => {
      setP((prev) => {
        prev?.resolve(null);
        return null;
      });
      dialog.current?.close();
    };
    window.addEventListener("popstate", leave);
    return () => {
      show = null;
      window.removeEventListener("popstate", leave);
    };
  }, []);

  useEffect(() => {
    if (p && !dialog.current?.open) dialog.current?.showModal();
  }, [p]);

  const finish = (answer: string | null) => {
    p?.resolve(answer);
    setP(null);
    dialog.current?.close();
  };

  return (
    <dialog
      ref={dialog}
      onCancel={(e) => {
        e.preventDefault();
        finish(null);
      }}
      onMouseDown={(e) => (downOnBackdrop.current = e.target === dialog.current)}
      onClick={(e) => e.target === dialog.current && downOnBackdrop.current && finish(null)}
      aria-labelledby="confirm-title"
      className="m-auto w-[min(26rem,calc(100vw-2rem))] rounded-2xl border border-border bg-card p-0 text-foreground shadow-2xl backdrop:bg-black/50 open:[animation:login-fade_0.15s_ease-out_both]"
    >
      {p && (
        <form
          method="dialog"
          className="space-y-4 p-5"
          onSubmit={(e) => {
            e.preventDefault();
            if (!p.input) return finish("");
            if (!text.trim()) return setError(true);
            finish(text.trim().slice(0, p.input.maxLength ?? 500));
          }}
        >
          <div>
            <h2 id="confirm-title" className="text-base font-bold">{p.title}</h2>
            {p.message && <p className="mt-1 text-sm text-muted-foreground">{p.message}</p>}
          </div>
          {p.input && (
            <Field label={p.input.label} htmlFor="confirm-input" required error={error ? "This can't be empty." : undefined}>
              <Input
                id="confirm-input"
                autoFocus
                value={text}
                maxLength={p.input.maxLength ?? 500}
                aria-invalid={error || undefined}
                onChange={(e) => {
                  setText(e.target.value);
                  setError(false);
                }}
              />
            </Field>
          )}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => finish(null)} autoFocus={!p.input}>{p.cancelLabel ?? "Cancel"}</Button>
            <Button type="submit" variant={p.danger ? "danger" : "primary"}>{p.confirmLabel ?? "Confirm"}</Button>
          </div>
        </form>
      )}
    </dialog>
  );
}
