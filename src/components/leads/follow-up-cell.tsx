"use client";

import { createContext, useContext, useEffect, useRef, useState, useTransition } from "react";
import { unstable_rethrow } from "next/navigation";
import { X } from "lucide-react";
import { toast } from "sonner";
import { addActivityAction, rescheduleActivityAction, toggleActivityAction, updateActivityAction } from "@/app/(app)/leads/actions";
import { ActivityForm } from "@/components/leads/activity-form";
import { RescheduleForm } from "@/components/leads/reschedule-form";
import { Blank } from "@/components/ui/blank";
import { Button } from "@/components/ui/button";
import { CloseCtx } from "@/components/ui/sheet";
import { SAVE_FAILED } from "@/lib/form-action";
import { cn, formatDate, istDayOf, niceName } from "@/lib/utils";

type Next = { id: number; typeId: number | null; title: string; comment: string | null; startsAt: Date; when: "overdue" | "today" | "upcoming" };
type Kind = { id: number; name: string; hasDate: boolean };
type Target = { leadId: number; learner: string; next?: Next };

const CUE = { overdue: "Overdue", today: "Today", upcoming: "" } as const;
const toneOf = (when: Next["when"]) => (when === "overdue" ? "text-danger" : when === "today" ? "text-brand" : "");
const cueText = (n: Next) => <>{formatDate(n.startsAt)}{CUE[n.when] && <> · {CUE[n.when]}</>}</>;

const Ctx = createContext<((t: Target, from: HTMLElement) => void) | null>(null);

/**
 * One popup for the whole Leads table: a cell's button opens it for that lead, with no navigation.
 * A lead with an open follow-up shows it (Mark done / Edit / Reschedule); one without goes straight to the plan form.
 * Focus moves to the first control on open and back to the clicked cell on close; Esc, ✕, Cancel and an outside click close it.
 */
export function FollowUpHost({ types, titles, children }: { types: Kind[]; titles: string[]; children: React.ReactNode }) {
  const [target, setTarget] = useState<Target | null>(null);
  const [rescheduling, setRescheduling] = useState(false);
  const [editing, setEditing] = useState(false);
  const [pending, start] = useTransition();
  const dialog = useRef<HTMLDialogElement>(null);
  const from = useRef<HTMLElement | null>(null);
  const downOnBackdrop = useRef(false);

  const close = () => dialog.current?.close();
  const open = (t: Target, el: HTMLElement) => {
    from.current = el;
    setRescheduling(false);
    setEditing(false);
    setTarget(t);
  };
  const onClose = () => {
    setTarget(null);
    if (from.current?.isConnected) from.current.focus();
  };

  // The content renders first, then the modal opens (it needs the controls to focus): the view's button, else the form's first field.
  useEffect(() => {
    const d = dialog.current;
    if (!target || !d) return;
    if (!d.open) d.showModal();
    d.querySelector<HTMLElement>("[data-autofocus], form select, form input")?.focus();
  }, [target, rescheduling, editing]);

  const n = target?.next;
  const viewing = !!n && !rescheduling && !editing;
  const plannable = types.filter((t) => t.hasDate); // a note is not a follow-up
  const markDone = () =>
    start(async () => {
      if (!target || !n) return;
      try {
        const r = await toggleActivityAction(n.id, target.leadId, true);
        if (!r.ok) return void toast.error(r.error ?? SAVE_FAILED);
        toast.success("Marked as done");
        close();
      } catch (e) {
        unstable_rethrow(e);
        toast.error(SAVE_FAILED);
      }
    });

  return (
    <Ctx.Provider value={open}>
      {children}
      <dialog
        ref={dialog}
        onClose={onClose}
        onMouseDown={(e) => (downOnBackdrop.current = e.target === dialog.current)}
        onClick={(e) => e.target === dialog.current && downOnBackdrop.current && close()}
        aria-labelledby="follow-up-title"
        className="thin-scroll m-auto max-h-[90vh] w-[min(40rem,calc(100vw-2rem))] max-w-none overflow-y-auto rounded-2xl border border-border bg-background p-0 text-foreground shadow-2xl backdrop:bg-black/50 open:[animation:login-fade_0.18s_ease-out_both]"
      >
        <div className="sticky top-0 z-20 flex items-center justify-between gap-3 border-b border-border bg-background/95 px-5 py-3 backdrop-blur">
          <h2 id="follow-up-title" className="min-w-0 truncate text-lg font-bold">
            {viewing ? "Follow-up" : editing ? "Edit follow-up" : rescheduling ? "Reschedule follow-up" : "Plan follow-up"}{target && ` · ${niceName(target.learner)}`}
          </h2>
          <button type="button" onClick={close} aria-label="Close" className="rounded-full p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground">
            <X size={18} />
          </button>
        </div>
        {target && (
          <div className="p-4 md:p-5">
            {viewing ? (
              <div className="grid gap-4">
                <div>
                  <p className="text-sm font-semibold">{n.title}</p>
                  <p className={cn("mt-0.5 text-sm tabular-nums", toneOf(n.when) || "text-muted-foreground")}>Planned for {cueText(n)}</p>
                  {n.comment && <p className="mt-2 whitespace-pre-wrap text-sm text-muted-foreground">{n.comment}</p>}
                </div>
                <div className="flex justify-end gap-2">
                  <Button type="button" variant="secondary" onClick={() => setEditing(true)}>Edit</Button>
                  <Button type="button" variant="secondary" onClick={() => setRescheduling(true)}>Reschedule</Button>
                  <Button type="button" data-autofocus onClick={markDone} disabled={pending} aria-busy={pending}>{pending ? "Saving…" : "Mark done"}</Button>
                </div>
              </div>
            ) : editing && n ? (
              <CloseCtx.Provider value={close}>
                <ActivityForm
                  key={`edit-${n.id}`}
                  action={(prev, form) => updateActivityAction(target.leadId, n.id, prev, form)}
                  types={plannable}
                  titles={titles}
                  initial={{ typeId: n.typeId, startsAt: istDayOf(n.startsAt), title: n.title, comment: n.comment ?? "" }}
                  submit="Save changes"
                  saved="Follow-up updated"
                />
              </CloseCtx.Provider>
            ) : rescheduling && n ? (
              <CloseCtx.Provider value={close}>
                <RescheduleForm key={`resched-${n.id}`} action={(prev, form) => rescheduleActivityAction(target.leadId, n.id, prev, form)} current={istDayOf(n.startsAt)} />
              </CloseCtx.Provider>
            ) : (
              <CloseCtx.Provider value={close}>
                <ActivityForm
                  key={target.leadId}
                  action={(prev, form) => addActivityAction(target.leadId, prev, form)}
                  types={plannable.length ? plannable : types}
                  titles={titles}
                  saved={plannable.length ? "Follow-up planned" : "Activity saved"}
                />
              </CloseCtx.Provider>
            )}
          </div>
        )}
      </dialog>
    </Ctx.Provider>
  );
}

/**
 * Leads table, "Follow up": the next open follow-up's date (overdue / today also said in words, not just colour) or "Add follow-up".
 * Both open the table's one popup (FollowUpHost). Without the right to manage activities it is plain text (the date) or N/A.
 */
export function FollowUpCell({ leadId, learner, next, canLog }: { leadId: number; learner: string; next?: Next; canLog: boolean }) {
  const open = useContext(Ctx);
  if (!next && !(canLog && open)) return <Blank />;
  if (next && !(canLog && open)) {
    return <span className={cn("tabular-nums", next.when !== "upcoming" && "font-semibold", toneOf(next.when))}>{cueText(next)}</span>;
  }
  return (
    <button
      type="button"
      aria-haspopup="dialog"
      onClick={(e) => open!({ leadId, learner, next }, e.currentTarget)}
      className={cn(
        "inline-block rounded py-1 text-sm font-semibold text-brand transition-transform duration-150 hover:underline active:scale-[0.97] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand",
        next && ["tabular-nums", toneOf(next.when)],
      )}
    >
      {next ? cueText(next) : "Add follow-up"}<span className="sr-only"> for {learner}</span>
    </button>
  );
}
