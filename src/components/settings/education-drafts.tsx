"use client";

import { createContext, useContext, useEffect, useState, useTransition } from "react";
import { Check } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { safely } from "@/lib/form-action";

export type Draft = { name: string; flag?: boolean; flag2?: boolean };
type Result = { ok: boolean; error?: string; errors: Record<string, string> };
type Edit = { kind: string; id: number | null; name: string; hasBranch?: boolean; flag2?: boolean };

type Ctx = {
  drafts: Record<string, Draft>;
  errors: Record<string, string>;
  pending: boolean;
  /** Remembers an edit; `saved` is what is stored, so putting it back clears the edit. */
  edit: (key: string, next: Draft, saved: Draft) => void;
  drop: (key: string) => void;
  submit: () => void;
};
const DraftsCtx = createContext<Ctx | null>(null);
export const useDrafts = () => {
  const c = useContext(DraftsCtx);
  if (!c) throw new Error("useDrafts needs <EducationDrafts>");
  return c;
};

/** Key of one row (`id` null: the "Add…" row) of a list. */
export const draftKey = (kind: string, id: number | null) => `${kind}:${id ?? "new"}`;

/**
 * Holds every unsaved edit of the three lists, so the one Save button in the page header can save them all. The inputs
 * stay mounted when a card is collapsed, and their edits live here, so nothing is lost by folding a card.
 */
export function EducationDrafts({ save, children }: { save: (edits: Edit[]) => Promise<Result>; children: React.ReactNode }) {
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [pending, start] = useTransition();

  const without = <T,>(m: Record<string, T>, key: string) => (key in m ? Object.fromEntries(Object.entries(m).filter(([k]) => k !== key)) : m);
  const clearError = (key: string) => setErrors((cur) => without(cur, key));
  const drop = (key: string) => { setDrafts((cur) => without(cur, key)); clearError(key); };
  const edit: Ctx["edit"] = (key, next, saved) => {
    if (next.name === saved.name && !!next.flag === !!saved.flag && !!next.flag2 === !!saved.flag2) drop(key);
    else { setDrafts((cur) => ({ ...cur, [key]: next })); clearError(key); }
  };

  // Closing the tab or window with unsaved edits asks first (BackLink does the same for in-app links, via data-dirty).
  const dirty = Object.keys(drafts).length > 0;
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  const submit = () => {
    if (pending) return;
    const edits = Object.entries(drafts).map(([key, d]): Edit => {
      const [kind, id] = key.split(":");
      return { kind: kind!, id: id === "new" ? null : Number(id), name: d.name, hasBranch: d.flag, flag2: d.flag2 };
    });
    if (edits.length === 0) return;
    const sentDrafts = drafts;
    start(async () => {
      const res = await safely(() => save(edits));
      if (!res.errors) return void toast.error(res.error ?? "Could not save."); // never reached the server: keep every edit
      const bad = res.errors;
      setErrors(bad);
      // Whatever went through is no longer an edit; the ones refused stay, with their message. So does anything
      // typed while the save was on its way (its value differs from what was sent).
      setDrafts((cur) => Object.fromEntries(Object.entries(cur).filter(([k, d]) => {
        const sent = sentDrafts[k];
        return k in bad || !sent || sent.name !== d.name || !!sent.flag !== !!d.flag || !!sent.flag2 !== !!d.flag2;
      })));
      if (res.ok) toast.success("Saved.");
      else toast.error(res.error ?? "Could not save.");
    });
  };

  return (
    <DraftsCtx.Provider value={{ drafts, errors, pending, edit, drop, submit }}>
      <div data-dirty={dirty ? "" : undefined}>{children}</div>
    </DraftsCtx.Provider>
  );
}

/** The page's one Save: saves every pending change in all three lists. */
export function SaveAllButton() {
  const { drafts, pending, submit } = useDrafts();
  const n = Object.keys(drafts).length;
  return (
    <Button type="button" onClick={submit} disabled={n === 0 || pending} aria-busy={pending} aria-label={n ? `Save ${n} unsaved ${n === 1 ? "change" : "changes"}` : "Save"}>
      <Check size={16} aria-hidden /> {pending ? "Saving…" : "Save"}
      {n > 0 && !pending && <span className="rounded-full bg-brand-foreground/20 px-1.5 text-xs tabular-nums" aria-hidden>{n}</span>}
    </Button>
  );
}
