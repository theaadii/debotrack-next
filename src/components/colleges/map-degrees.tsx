"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";
import { Link2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Sheet, useCloseSheet } from "@/components/ui/sheet";

type Degree = { id: number; name: string };

/** The popup's body: a checkbox per degree, and one Save that replaces what the college offers. */
function Picker({ degrees, selected, save }: { degrees: Degree[]; selected: number[]; save: (ids: number[]) => Promise<{ ok: boolean; error?: string }> }) {
  const close = useCloseSheet();
  const [ticked, setTicked] = useState(() => new Set(selected));
  const [pending, start] = useTransition();
  const toggle = (id: number) => setTicked((cur) => { const n = new Set(cur); if (!n.delete(id)) n.add(id); return n; });
  const submit = () => start(async () => {
    const res = await save([...ticked]);
    if (!res.ok) return void toast.error(res.error ?? "Could not save.");
    toast.success("Degrees saved.");
    close?.();
  });

  if (degrees.length === 0) return <p className="text-sm text-muted-foreground">There are no degrees yet. Add them under Settings → Degrees, branches &amp; designations first.</p>;
  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-2 text-sm">
        <span className="text-muted-foreground" aria-live="polite">{ticked.size} of {degrees.length} selected</span>
        <div className="flex gap-1">
          <Button type="button" variant="ghost" size="sm" onClick={() => setTicked(new Set(degrees.map((d) => d.id)))}>Select all</Button>
          <Button type="button" variant="ghost" size="sm" onClick={() => setTicked(new Set())}>Clear</Button>
        </div>
      </div>
      <ul className="thin-scroll max-h-[50vh] divide-y divide-border overflow-y-auto rounded-lg border border-border">
        {degrees.map((d) => (
          <li key={d.id}>
            <label className="flex cursor-pointer items-center gap-3 px-3 py-2.5 text-sm hover:bg-muted/50">
              <input type="checkbox" className="h-4 w-4 accent-[var(--brand)]" checked={ticked.has(d.id)} onChange={() => toggle(d.id)} />
              {d.name}
            </label>
          </li>
        ))}
      </ul>
      <div className="flex justify-end gap-2">
        <Button type="button" variant="secondary" onClick={() => close?.()}>Cancel</Button>
        <Button type="button" onClick={submit} disabled={pending}>{pending ? "Saving…" : "Save"}</Button>
      </div>
    </div>
  );
}

/** "Map degrees" button: opens a popup to choose which degrees this college offers. */
export function MapDegrees({ collegeName, degrees, selected, save }: { collegeName: string; degrees: Degree[]; selected: number[]; save: (ids: number[]) => Promise<{ ok: boolean; error?: string }> }) {
  // Keyed on what is saved, so after a save (or a change elsewhere) the boxes start from the stored list again.
  return (
    <Sheet label={<><Link2 size={16} aria-hidden /> Map degrees</>} title={`Degrees · ${collegeName}`} position="center">
      <Picker key={selected.join(",")} degrees={degrees} selected={selected} save={save} />
    </Sheet>
  );
}
