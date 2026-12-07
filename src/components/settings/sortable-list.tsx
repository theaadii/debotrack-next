"use client";

import { useState, useTransition } from "react";
import { GripVertical, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/field";
import { ConfirmButton } from "@/components/confirm-button";
import { FreshOnVisit } from "@/components/fresh-on-visit";
import { cn } from "@/lib/utils";
import { safely } from "@/lib/form-action";

type Row = { id: number; name: string; flag?: boolean };

/**
 * A Settings list whose order is the order everyone picks from: drag a row by its handle and the new order
 * is saved at once. Each row can be renamed or deleted; `flag` adds a tick box per row (e.g. "Has a branch").
 */
export function SortableListCard({
  title,
  hint,
  noun,
  rows: initial,
  save,
  del,
  reorder,
  deleteNote,
  flag,
  action,
}: {
  title: string;
  hint: string;
  noun: string;
  rows: Row[];
  save: (id: number | null, form: FormData) => Promise<void>;
  del: (id: number) => Promise<void>;
  reorder: (ids: number[]) => Promise<{ ok: boolean; error?: string }>;
  deleteNote: string;
  flag?: { label: string; hint: string };
  /** Shown at the card's top right (e.g. a "Map" button). */
  action?: React.ReactNode;
}) {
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
    <Card>
      <div className="mb-1 flex items-start justify-between gap-2">
        <CardTitle>{title}</CardTitle>
        {action}
      </div>
      <p className="mb-3 text-xs text-muted-foreground">{hint} Drag ⋮⋮ to change the order everyone sees.</p>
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
        {rows.map((r, i) => (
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
            className={cn("relative flex items-center gap-1.5 rounded-lg", drag?.from === i && "opacity-40")}
          >
            {at === i && <span className="pointer-events-none absolute inset-x-0 -top-1 z-10 h-0.5 rounded bg-brand" />}
            {at === rows.length && i === rows.length - 1 && <span className="pointer-events-none absolute inset-x-0 -bottom-1 z-10 h-0.5 rounded bg-brand" />}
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
            <form action={save.bind(null, r.id)} className="flex flex-1 items-center gap-2">
              <Input name="name" defaultValue={r.name} aria-label={`${title}: ${r.name}`} maxLength={200} />
              {flag && (
                <label className="flex shrink-0 items-center gap-1.5 text-xs font-semibold text-muted-foreground" title={flag.hint}>
                  <input type="checkbox" name="has_branch" defaultChecked={r.flag} className="h-4 w-4 accent-[var(--brand)]" aria-label={`${r.name}: ${flag.label}`} />
                  {flag.label}
                </label>
              )}
              <Button type="submit" variant="secondary" size="sm">Save</Button>
            </form>
            <form action={del.bind(null, r.id)}>
              <ConfirmButton message={`Delete ${r.name}? ${deleteNote}`} variant="ghost" size="icon" aria-label={`Delete ${r.name}`}><Trash2 size={16} /></ConfirmButton>
            </form>
          </li>
        ))}
      </ul>
      <form action={save.bind(null, null)} className="mt-3 flex items-center gap-2 border-t border-border pt-3">
        <Input name="name" placeholder={`Add a ${noun}…`} aria-label={`Add a ${noun}`} maxLength={200} />
        {flag && (
          <label className="flex shrink-0 items-center gap-1.5 text-xs font-semibold text-muted-foreground" title={flag.hint}>
            <input type="checkbox" name="has_branch" className="h-4 w-4 accent-[var(--brand)]" aria-label={`New ${noun}: ${flag.label}`} />
            {flag.label}
          </label>
        )}
        <Button type="submit" size="sm">Add</Button>
      </form>
    </Card>
    </FreshOnVisit>
  );
}
