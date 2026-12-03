"use client";

import { useState, useTransition } from "react";
import { ArrowDown, ArrowUp, GripVertical, Trash2 } from "lucide-react";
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
 * A Settings list whose order is the order everyone picks from: drag a row by its handle (or use ↑ ↓) and the new order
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
}) {
  const [rows, setRows] = useState(initial);
  // A new list from the server (after a save, an add or a delete) replaces the local order.
  const [seen, setSeen] = useState(initial);
  if (seen !== initial) {
    setSeen(initial);
    setRows(initial);
  }
  const [dragging, setDragging] = useState<number | null>(null);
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

  return (
    <FreshOnVisit>
    <Card>
      <CardTitle className="mb-1">{title}</CardTitle>
      <p className="mb-3 text-xs text-muted-foreground">{hint} Drag ⋮⋮ to change the order everyone sees.</p>
      <ul className="thin-scroll max-h-[28rem] space-y-1.5 overflow-y-auto pr-1">
        {rows.map((r, i) => (
          <li
            key={r.id}
            draggable
            onDragStart={(e) => {
              setDragging(i);
              e.dataTransfer.effectAllowed = "move";
            }}
            onDragOver={(e) => {
              e.preventDefault();
              e.dataTransfer.dropEffect = "move";
            }}
            onDrop={(e) => {
              e.preventDefault();
              if (dragging !== null) move(dragging, i);
              setDragging(null);
            }}
            onDragEnd={() => setDragging(null)}
            className={cn("flex items-center gap-1.5 rounded-lg", dragging === i && "opacity-40", dragging !== null && dragging !== i && "outline-dashed outline-1 outline-border")}
          >
            <span className="cursor-grab text-muted-foreground active:cursor-grabbing" aria-hidden title="Drag to sort">
              <GripVertical size={16} />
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
            <Button type="button" variant="ghost" size="icon" onClick={() => move(i, i - 1)} disabled={i === 0} aria-label={`Move ${r.name} up`}><ArrowUp size={15} /></Button>
            <Button type="button" variant="ghost" size="icon" onClick={() => move(i, i + 1)} disabled={i === rows.length - 1} aria-label={`Move ${r.name} down`}><ArrowDown size={15} /></Button>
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
