"use client";

import { startTransition, useEffect, useRef, type FormEvent, type RefObject } from "react";
import { useRouter } from "next/navigation";
import { Button, ButtonLink } from "@/components/ui/button";
import { confirmLeave } from "@/components/ui/confirm";
import { asLeft } from "@/components/list/remember-list";
import type { FormState } from "@/lib/form-state";

/**
 * onSubmit for a form wired to a server action. React resets a form after every `action` submit, putting dropdowns and
 * dates back to what they first showed; submitting from here keeps what is on screen. Leave `action` on the form too.
 */
export const keepValues = (action: (form: FormData) => void) => (e: FormEvent<HTMLFormElement>) => {
  e.preventDefault();
  const data = new FormData(e.currentTarget, (e.nativeEvent as SubmitEvent).submitter);
  startTransition(() => action(data));
};

/**
 * Behaviour every create / edit form shares:
 *  - focuses the first field on open (not on touch screens, where it would pop the keyboard up),
 *  - after a failed save, scrolls to and focuses the first field with an error,
 *  - warns before the page is closed or left while there are unsaved changes,
 *  - Ctrl / ⌘ + Enter saves.
 */
export function useFormBehaviour(ref: RefObject<HTMLFormElement | null>, state: FormState, pending: boolean) {
  const dirty = useRef(false);
  const submitted = useRef(false);

  useEffect(() => {
    const form = ref.current;
    if (!form) return;
    if (!window.matchMedia("(pointer: coarse)").matches && !state.values) {
      form.querySelector<HTMLElement>("input:not([type=hidden]):not([readonly]):not([disabled]), button[aria-haspopup=listbox]:not([disabled]), textarea")?.focus({ preventScroll: true });
    }
    // A popup (<dialog>) inside the form, like the degree picker, has its own boxes and Save: they don't dirty or submit the form.
    const inPopup = (e: Event) => e.target instanceof Element && !!e.target.closest("dialog");
    const markDirty = (e: Event) => {
      if (inPopup(e)) return;
      dirty.current = true;
      form.dataset.dirty = "";
    };
    const warn = (e: BeforeUnloadEvent) => {
      if (dirty.current && !submitted.current) e.preventDefault();
    };
    const keys = (e: KeyboardEvent) => {
      if (inPopup(e)) {
        if (e.key === "Enter" && e.target instanceof HTMLInputElement) e.preventDefault(); // Enter on a box would submit the form
        return;
      }
      if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
        e.preventDefault();
        // Not while Save is switched off (a save is already on its way).
        if (!form.querySelector("button[type=submit]:disabled")) form.requestSubmit();
      }
    };
    form.addEventListener("input", markDirty);
    form.addEventListener("change", markDirty);
    form.addEventListener("keydown", keys);
    window.addEventListener("beforeunload", warn);
    return () => {
      form.removeEventListener("input", markDirty);
      form.removeEventListener("change", markDirty);
      form.removeEventListener("keydown", keys);
      window.removeEventListener("beforeunload", warn);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!pending) return;
    submitted.current = true;
    delete ref.current?.dataset.dirty;
  }, [pending, ref]);

  // A save that came back with errors: the person is still editing.
  useEffect(() => {
    if (!state.error && !state.fieldErrors && !state.duplicate) return;
    submitted.current = false;
    const form = ref.current;
    if (form && dirty.current) form.dataset.dirty = "";
    const first = form?.querySelector<HTMLElement>("[aria-invalid=true]");
    if (first) {
      first.scrollIntoView({ block: "center", behavior: "smooth" });
      first.focus({ preventScroll: true });
    } else {
      form?.querySelector("[role=alert]")?.scrollIntoView({ block: "center", behavior: "smooth" });
    }
  }, [state, ref]);

  return dirty;
}

/** The red box at the top of a form: the general message, and a link to every field that needs attention. */
export function ErrorSummary({ state }: { state: FormState }) {
  const fields = Object.entries(state.fieldErrors ?? {});
  if (!state.error && fields.length === 0) return null;
  return (
    <div role="alert" className="rounded-lg border border-danger/40 bg-danger/10 px-3 py-2.5 text-sm text-danger">
      <p className="font-semibold">{state.error ?? "Please fix the highlighted fields."}</p>
      {fields.length > 0 && (
        <ul className="mt-1 list-disc space-y-0.5 pl-5 text-xs">
          {fields.map(([name, msg]) => (
            <li key={name}>
              <button
                type="button"
                className="text-left underline underline-offset-2"
                onClick={(e) => {
                  // Pages you have left stay in the document with the same ids: look in this form first.
                  const root = e.currentTarget.closest("form") ?? document;
                  const el = root.querySelector<HTMLElement>(`[id="${name}"]`) ?? root.querySelector<HTMLElement>(`[name="${name}"]`);
                  el?.scrollIntoView({ block: "center", behavior: "smooth" });
                  el?.focus({ preventScroll: true });
                }}
              >
                {msg}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** Save / Cancel kept in view at the bottom, above the footer, so a long form never needs a scroll to submit. */
export function ActionBar({ pending, submitLabel, cancelHref, danger, dirty, inCard }: { pending: boolean; submitLabel: string; cancelHref?: string; danger?: boolean; dirty?: RefObject<boolean>; inCard?: boolean }) {
  // Inside a card it spans the card edge to edge (matching its padding and background); on a page, the page's.
  const router = useRouter();
  const edge = inCard ? "-mx-4 -mb-4 rounded-b-2xl bg-card px-4 md:-mx-5 md:-mb-5 md:px-5" : "-mx-3 bg-background px-3 md:-mx-5 md:px-5";
  return (
    <div className={`sticky bottom-[var(--footer-h)] z-10 mt-2 flex flex-wrap items-center gap-3 border-t border-border py-3 ${edge}`}>
      <Button type="submit" disabled={pending} variant={danger ? "danger" : "primary"} aria-busy={pending}>
        {pending ? "Saving…" : submitLabel}
      </Button>
      {cancelHref && (
        <ButtonLink
          href={cancelHref}
          variant="secondary"
          onClick={async (e: React.MouseEvent) => {
            if (e.metaKey || e.ctrlKey || e.shiftKey) return; // opening in a new tab
            const unsaved = !!dirty?.current;
            const to = asLeft(cancelHref); // a list comes back filtered the way it was left
            if (!unsaved && to === cancelHref) return;
            e.preventDefault();
            if (!unsaved || (await confirmLeave())) router.push(to);
          }}
        >
          Cancel
        </ButtonLink>
      )}
      <span className="ml-auto hidden text-xs text-muted-foreground md:inline">
        <span aria-hidden className="text-danger">*</span> required · Ctrl+Enter to save
      </span>
    </div>
  );
}
