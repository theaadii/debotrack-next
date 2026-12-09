"use client";

import { startTransition, useEffect, useRef, type RefObject } from "react";
import { Button } from "@/components/ui/button";
import type { FormState } from "@/lib/form-state";

/**
 * "Another learner has this phone or email": shows who does and asks what to do. The choice posts the form again
 * with match_choice / match_id / match_seen (see askAboutMatch). Closing it changes nothing.
 */
export function DuplicateDialog({ state, formRef, action }: { state: FormState; formRef: RefObject<HTMLFormElement | null>; action: (form: FormData) => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const shown = useRef<FormState>(null);
  const match = state.duplicate;

  useEffect(() => {
    const el = dialog.current;
    if (!el || !state.duplicate || shown.current === state) return;
    shown.current = state;
    el.showModal();
    // React's autoFocus runs while the dialog is still closed, so focus it here: Enter must not open a link.
    el.querySelector<HTMLElement>("[data-cancel]")?.focus();
    // Leaving the page (the route stays mounted) must not leave a modal open behind it.
    return () => el.close();
  }, [state]);

  const choose = (choice: "merge" | "separate", id?: number) => {
    if (!formRef.current || !match) return;
    const data = new FormData(formRef.current);
    data.set("match_choice", choice);
    data.set("match_seen", match.seen);
    if (id) data.set("match_id", String(id));
    dialog.current?.close();
    startTransition(() => action(data));
  };

  return (
    <dialog ref={dialog} aria-labelledby="duplicate-title" className="m-auto w-[min(30rem,calc(100vw-2rem))] rounded-2xl border border-border bg-card p-0 text-foreground shadow-2xl backdrop:bg-black/50">
      {match && (
        <div className="space-y-4 p-5">
          <div>
            <h2 id="duplicate-title" className="text-base font-bold">This phone or email is already saved</h2>
            <p className="mt-1 text-sm text-muted-foreground">Nothing has been saved yet.</p>
          </div>
          <ul className="max-h-64 space-y-2 overflow-y-auto">
            {match.matches.map((m) => (
              <li key={m.id} className="flex items-start justify-between gap-3 rounded-lg border border-border p-3 text-sm">
                <div className="min-w-0">
                  {m.open ? <a href={`/learners/${m.id}`} target="_blank" className="font-semibold text-brand underline">{m.name}</a> : <p className="font-semibold">{m.name}</p>}
                  {m.details.map((d) => <p key={d} className="break-words text-muted-foreground">{d}</p>)}
                </div>
                {match.merge && m.open && <Button type="button" size="sm" onClick={() => choose("merge", m.id)} aria-label={`Merge with ${m.name}`}>Merge</Button>}
              </li>
            ))}
          </ul>
          <ul className="space-y-1 text-sm">
            {match.merge && <li><strong>Merge:</strong> {match.merge}</li>}
            <li><strong>Keep separate:</strong> {match.separate}</li>
          </ul>
          <div className="flex flex-wrap justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => dialog.current?.close()} data-cancel>Cancel</Button>
            <Button type="button" variant={match.merge ? "secondary" : "primary"} onClick={() => choose("separate")}>Keep separate</Button>
          </div>
        </div>
      )}
    </dialog>
  );
}
