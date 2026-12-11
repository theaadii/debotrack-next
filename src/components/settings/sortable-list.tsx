"use client";

import { useId, useState, useTransition } from "react";
import { ChevronDown, GripVertical, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Card, CardTitle } from "@/components/ui/card";
import { FieldError, Input } from "@/components/ui/field";
import { ConfirmButton } from "@/components/confirm-button";
import { FreshOnVisit } from "@/components/fresh-on-visit";
import { cn } from "@/lib/utils";
import { safely } from "@/lib/form-action";
import { draftKey, useDrafts } from "./education-drafts";

type Row = { id: number; name: string; flag?: boolean; flag2?: boolean };

/**
 * A Settings list whose order is the order everyone picks from: drag a row by its handle and the new order
 * is saved at once. Each row can be renamed or deleted; `flag` (and `flag2`) add a tick box per row (e.g. "Has a branch").
 * Renames and additions are not saved here: they wait in <EducationDrafts> for the page's one Save button.
 * The card starts folded; its header is the toggle, and the editing UI stays mounted while folded.
 */
export function SortableListCard({
  title,
  hint,
  noun,
  kind,
  rows: initial,
  del,
  reorder,
  deleteNote,
  flag,
  flag2,
  extra,
  className,
}: {
  title: string;
  hint: string;
  noun: string;
  kind: string;
  rows: Row[];
  del: (id: number) => Promise<{ ok: boolean; error?: string }>;
  reorder: (ids: number[]) => Promise<{ ok: boolean; error?: string }>;
  deleteNote: string;
  flag?: { label: string; hint: string };
  flag2?: { label: string; hint: string };
  /** Shown beside the hint inside the open card (e.g. the degree "Map" button). */
  extra?: React.ReactNode;
  className?: string;
}) {
  const { drafts, errors, edit, drop: dropDraft, submit } = useDrafts();
  const [open, setOpen] = useState(false);
  const bodyId = useId();
  const mine = (m: Record<string, unknown>) => Object.keys(m).filter((k) => k.startsWith(`${kind}:`)).length;
  const unsaved = mine(drafts);
  // A newly refused entry opens its card, so the message is not hidden in a folded one; the header still folds it after.
  const errorCount = mine(errors);
  const [seenErrors, setSeenErrors] = useState(0);
  if (errorCount !== seenErrors) {
    setSeenErrors(errorCount);
    if (errorCount > seenErrors) setOpen(true);
  }
  const newKey = draftKey(kind, null);
  const boxes = [flag && { ...flag, field: "flag" as const }, flag2 && { ...flag2, field: "flag2" as const }].filter((b) => !!b);
  // Enter in a field saves, as it did when each row was its own form.
  const enterSaves = (e: React.KeyboardEvent) => {
    if (e.key !== "Enter") return;
    e.preventDefault();
    submit();
  };
  const [rows, setRows] = useState(initial);
  // A new list from the server (after a save, an add or a delete) replaces the local order.
  const [seen, setSeen] = useState(initial);
  if (seen !== initial) {
    setSeen(initial);
    setRows(initial);
  }
  // `slot`: the row it would land before (rows.length = after the last); shown as a line between rows.
  const [drag, setDrag] = useState<{ from: number; slot: number } | null>(null);
  const at = drag && drag.slot !== drag.from && drag.slot !== drag.from + 1 ? drag.slot : null;
  const [, start] = useTransition();

  const commit = (next: Row[]) => {
    const before = rows;
    setRows(next);
    start(async () => {
      const res = await safely(() => reorder(next.map((r) => r.id)));
      if (!res.ok) {
        setRows(before);
        toast.error(res.error ?? "Could not save the new order.");
      }
    });
  };
  const move = (from: number, to: number) => {
    if (to < 0 || to >= rows.length || from === to) return;
    const next = [...rows];
    const [it] = next.splice(from, 1);
    next.splice(to, 0, it!);
    commit(next);
  };

  const drop = () => {
    if (drag && at !== null) move(drag.from, at > drag.from ? at - 1 : at);
    setDrag(null);
  };

  return (
    <FreshOnVisit>
    <Card className={className}>
      <button
        type="button"
        aria-expanded={open}
        aria-controls={bodyId}
        onClick={() => setOpen(!open)}
        className="-m-1 flex w-[calc(100%+0.5rem)] cursor-pointer items-center gap-2 rounded-lg p-1 text-left hover:bg-muted/50 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-brand"
      >
        <CardTitle className="min-w-0 flex-1 truncate">{title}</CardTitle>
        {unsaved > 0 && <span className="shrink-0 text-xs font-semibold text-brand">{unsaved} unsaved</span>}
        <span className="shrink-0 rounded-full bg-muted px-2 py-0.5 text-xs font-semibold tabular-nums text-muted-foreground" aria-label={`${rows.length} ${rows.length === 1 ? noun : `${noun}s`}`}>{rows.length}</span>
        <ChevronDown size={18} aria-hidden className={cn("shrink-0 text-muted-foreground transition-transform duration-200 ease-[cubic-bezier(0.23,1,0.32,1)] motion-reduce:transition-none", open && "rotate-180")} />
      </button>
      {/* Folds with grid rows 0fr to 1fr (no height measuring). Inert while folded: still mounted, so its edits are kept,
          but out of the tab order and the screen reader's view. */}
      <div id={bodyId} inert={!open} className={cn("grid transition-[grid-template-rows] duration-200 ease-[cubic-bezier(0.23,1,0.32,1)] motion-reduce:transition-none", open ? "grid-rows-[1fr]" : "grid-rows-[0fr]")}>
      <div className="-mx-1 min-h-0 overflow-hidden px-1">
      <div className="mb-3 mt-2 flex items-start justify-between gap-3">
        <p className="min-w-0 text-xs text-muted-foreground">{hint} Drag ⋮⋮ to change the order everyone sees.</p>
        {extra}
      </div>
      <ul
        className="thin-scroll max-h-[28rem] space-y-1.5 overflow-y-auto py-1 pr-1"
        onDragOver={(e) => {
          if (!drag) return;
          e.preventDefault();
          // Near the top or bottom edge the list scrolls on its own, so a long list can be dragged all the way.
          const box = e.currentTarget.getBoundingClientRect();
          if (e.clientY < box.top + 40) e.currentTarget.scrollTop -= 14;
          else if (e.clientY > box.bottom - 40) e.currentTarget.scrollTop += 14;
        }}
        onDrop={(e) => {
          e.preventDefault();
          drop();
        }}
      >
        {rows.map((r, i) => {
          const key = draftKey(kind, r.id);
          const saved = { name: r.name, flag: r.flag, flag2: r.flag2 };
          const now = drafts[key] ?? saved;
          return (
          <li
            key={r.id}
            onDragOver={(e) => {
              if (!drag) return;
              e.preventDefault();
              e.dataTransfer.dropEffect = "move";
              // Upper half of a row: before it. Lower half: after it.
              const box = e.currentTarget.getBoundingClientRect();
              const slot = e.clientY < box.top + box.height / 2 ? i : i + 1;
              if (slot !== drag.slot) setDrag({ from: drag.from, slot });
            }}
            className={cn("relative rounded-lg", drag?.from === i && "opacity-40")}
          >
            {at === i && <span className="pointer-events-none absolute inset-x-0 -top-1 z-10 h-0.5 rounded bg-brand" />}
            {at === rows.length && i === rows.length - 1 && <span className="pointer-events-none absolute inset-x-0 -bottom-1 z-10 h-0.5 rounded bg-brand" />}
            <div className="flex items-center gap-1.5">
            <span
              draggable
              onDragStart={(e) => {
                const row = e.currentTarget.closest("li");
                if (row) e.dataTransfer.setDragImage(row, 16, 16);
                e.dataTransfer.setData("text/plain", String(r.id)); // Firefox won't start a drag without it
                e.dataTransfer.effectAllowed = "move";
                setDrag({ from: i, slot: i });
              }}
              onDragEnd={() => setDrag(null)}
              className="flex h-9 w-8 shrink-0 cursor-grab items-center justify-center rounded-md text-muted-foreground hover:bg-muted active:cursor-grabbing"
              role="button"
              tabIndex={0}
              onKeyDown={(e) => {
                if (e.key !== "ArrowUp" && e.key !== "ArrowDown") return;
                e.preventDefault();
                move(i, e.key === "ArrowUp" ? i - 1 : i + 1);
              }}
              aria-label={`Move ${r.name}: drag it, or press the up or down arrow key`}
              title="Drag to sort"
            >
              <GripVertical size={18} />
            </span>
            <div className="flex flex-1 items-center gap-2">
              <Input
                value={now.name}
                onChange={(e) => edit(key, { ...now, name: e.target.value }, saved)}
                onKeyDown={enterSaves}
                aria-label={`${title}: ${r.name}`} aria-invalid={!!errors[key]} aria-describedby={errors[key] ? `${bodyId}-${r.id}` : undefined} maxLength={200}
              />
              {boxes.map((b) => (
                <label key={b.field} className="flex shrink-0 items-center gap-1.5 text-xs font-semibold text-muted-foreground" title={b.hint}>
                  <input type="checkbox" checked={!!now[b.field]} onChange={(e) => edit(key, { ...now, [b.field]: e.target.checked }, saved)} className="h-4 w-4 accent-[var(--brand)]" aria-label={`${r.name}: ${b.label}`} />
                  {b.label}
                </label>
              ))}
            </div>
            <form action={async () => {
              const res = await safely(() => del(r.id));
              if (!res.ok) return void toast.error(res.error ?? "Could not delete.");
              dropDraft(key);
              toast.success("Deleted.");
            }}>
              <ConfirmButton message={`Delete ${r.name}? ${deleteNote}`} variant="ghost" size="icon" aria-label={`Delete ${r.name}`}><Trash2 size={16} /></ConfirmButton>
            </form>
            </div>
            <FieldError id={`${bodyId}-${r.id}`} message={errors[key]} />
          </li>
          );
        })}
      </ul>
      <div className="mt-3 border-t border-border pt-3">
        <div className="flex items-center gap-2">
          <Input
            value={drafts[newKey]?.name ?? ""} onChange={(e) => edit(newKey, { ...drafts[newKey], name: e.target.value }, { name: "" })}
            onKeyDown={enterSaves} placeholder={`Add a ${noun}…`} aria-label={`Add a ${noun}`} aria-invalid={!!errors[newKey]} aria-describedby={errors[newKey] ? `${bodyId}-new` : undefined} maxLength={200}
          />
          {boxes.map((b) => (
            <label key={b.field} className="flex shrink-0 items-center gap-1.5 text-xs font-semibold text-muted-foreground" title={b.hint}>
              <input type="checkbox" checked={!!drafts[newKey]?.[b.field]} onChange={(e) => edit(newKey, { ...drafts[newKey], name: drafts[newKey]?.name ?? "", [b.field]: e.target.checked }, { name: "" })} className="h-4 w-4 accent-[var(--brand)]" aria-label={`New ${noun}: ${b.label}`} />
              {b.label}
            </label>
          ))}
        </div>
        <FieldError id={`${bodyId}-new`} message={errors[newKey]} />
      </div>
      </div>
      </div>
    </Card>
    </FreshOnVisit>
  );
}
