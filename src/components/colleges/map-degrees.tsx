"use client";

import { useRef, useState, useTransition } from "react";
import { toast } from "sonner";
import { ArrowLeft, Link2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/field";
import { Sheet, useCloseSheet } from "@/components/ui/sheet";

type Degree = { id: number; name: string };
type Save = (ids: number[]) => Promise<{ ok: boolean; error?: string }>;

/** The popup's body: a checkbox per degree, and one Save that replaces what the college offers. */
function Picker({ degrees, selected, save, onDone, onCancel, notice = "Degrees saved." }: { degrees: Degree[]; selected: number[]; save: Save; onDone?: () => void; onCancel?: () => void; notice?: string }) {
  const close = useCloseSheet();
  const [ticked, setTicked] = useState(() => new Set(selected));
  const [pending, start] = useTransition();
  const all = degrees.length > 0 && degrees.every((d) => ticked.has(d.id));
  const toggle = (id: number) => setTicked((cur) => { const n = new Set(cur); if (!n.delete(id)) n.add(id); return n; });
  const submit = () => start(async () => {
    const res = await save([...ticked]);
    if (!res.ok) return void toast.error(res.error ?? "Could not save.");
    toast.success(notice);
    (onDone ?? close)?.();
  });

  if (degrees.length === 0) return <p className="text-sm text-muted-foreground">There are no degrees yet. Add them under Settings → Degrees, branches &amp; designations first.</p>;
  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-2 text-sm">
        <span className="text-muted-foreground" aria-live="polite">{ticked.size} of {degrees.length} selected</span>
        <Button type="button" variant="ghost" size="sm" onClick={() => setTicked(all ? new Set() : new Set(degrees.map((d) => d.id)))}>{all ? "Deselect all" : "Select all"}</Button>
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
        <Button type="button" variant="secondary" onClick={() => (onCancel ?? close)?.()}>Cancel</Button>
        <Button type="button" onClick={submit} disabled={pending}>{pending ? "Saving…" : "Save"}</Button>
      </div>
    </div>
  );
}

/** "Map degrees" button on a college's page: opens a popup to choose which degrees this college offers. */
export function MapDegrees({ collegeName, degrees, selected, save }: { collegeName: string; degrees: Degree[]; selected: number[]; save: Save }) {
  // Keyed on what is saved and on each close, so unsaved ticks are dropped and the boxes start from the stored list again.
  const [closes, setCloses] = useState(0);
  return (
    <Sheet label={<><Link2 size={16} aria-hidden /> Map</>} labelText="Map degrees" title={`Degrees · ${collegeName}`} position="center" onClosed={() => setCloses((n) => n + 1)}>
      <Picker key={`${selected.join(",")}:${closes}`} degrees={degrees} selected={selected} save={save} />
    </Sheet>
  );
}

/**
 * The same "Map" popup inside the Add / Edit college form. Nothing is saved here: the choice rides along as the hidden
 * "degree_ids" field ("3,7,12") and the form's own Save stores it with the college.
 */
export function MapDegreesField({ collegeName, degrees, selected = [] }: { collegeName?: string; degrees: Degree[]; selected?: number[] }) {
  const [ids, setIds] = useState(selected);
  const hidden = useRef<HTMLInputElement>(null);
  const [closes, setCloses] = useState(0); // bumped when the popup closes, so unsaved ticks are dropped
  // The popup's own boxes don't dirty the form (see useFormBehaviour); a Save that changes the choice does, here.
  const choose: Save = async (next) => {
    if (next.join() !== ids.join()) hidden.current?.dispatchEvent(new Event("input", { bubbles: true }));
    setIds(next);
    return { ok: true };
  };
  return (
    <div>
      <p className="mb-1.5 text-sm font-semibold">Degrees offered</p>
      <input ref={hidden} type="hidden" name="degree_ids" value={ids.join(",")} />
      <div className="flex items-center gap-3">
        <Sheet label={<><Link2 size={16} aria-hidden /> Map</>} labelText="Map degrees" title={collegeName ? `Degrees · ${collegeName}` : "Degrees offered"} position="center" onClosed={() => setCloses((n) => n + 1)}>
          <Picker key={`${ids.join(",")}:${closes}`} degrees={degrees} selected={ids} save={choose} notice="Degrees chosen. They are saved with the college." />
        </Sheet>
        <span className="text-sm text-muted-foreground" aria-live="polite">{ids.length ? `${ids.length} selected` : "None selected"}</span>
      </div>
    </div>
  );
}

type College = { id: number; name: string; city: string | null };

/**
 * "Map" button on the Degree / Course card: pick a college from the list, then the same degree checkboxes slide in for it.
 * Saving goes back to the list so several colleges can be done in a row.
 */
export function MapCollege({ colleges, degrees, offered, save }: { colleges: College[]; degrees: Degree[]; offered: Record<number, number[]>; save: (collegeId: number, ids: number[]) => Promise<{ ok: boolean; error?: string }> }) {
  const [picked, setPicked] = useState<College | null>(null);
  const [q, setQ] = useState("");
  const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
  const shown = colleges.filter((c) => !q || norm(`${c.name} ${c.city ?? ""}`).includes(norm(q)));

  return (
    <Sheet label={<><Link2 size={16} aria-hidden /> Map</>} labelText="Map degrees" title={picked ? `Degrees · ${picked.name}` : "Map degrees to a college"} position="center" onClosed={() => { setPicked(null); setQ(""); }}>
      {picked ? (
        <div className="space-y-3 [animation:login-fade_0.18s_ease-out_both]">
          <Button type="button" variant="ghost" size="sm" onClick={() => setPicked(null)}><ArrowLeft size={14} aria-hidden /> All colleges</Button>
          <Picker key={`${picked.id}:${(offered[picked.id] ?? []).join(",")}`} degrees={degrees} selected={offered[picked.id] ?? []} save={(ids) => save(picked.id, ids)} onDone={() => setPicked(null)} onCancel={() => setPicked(null)} />
        </div>
      ) : (
        <div className="space-y-3">
          <Input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search a college or city…" aria-label="Search colleges" />
          {colleges.length === 0 ? (
            <p className="text-sm text-muted-foreground">There are no colleges yet. Add them under Learners → Schools &amp; Colleges.</p>
          ) : shown.length === 0 ? (
            <p className="text-sm text-muted-foreground">No colleges match.</p>
          ) : (
            <ul className="thin-scroll max-h-[55vh] divide-y divide-border overflow-y-auto rounded-lg border border-border">
              {shown.map((c) => {
                const n = offered[c.id]?.length ?? 0;
                return (
                  <li key={c.id}>
                    <button type="button" onClick={() => setPicked(c)} className="flex w-full items-center justify-between gap-3 px-3 py-2.5 text-left text-sm hover:bg-muted/50 focus-visible:bg-muted/50 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand">
                      <span className="min-w-0">
                        <span className="block truncate font-semibold">{c.name}</span>
                        <span className="block truncate text-xs"><span className="text-muted-foreground">{c.city ?? "N/A"}</span></span>
                      </span>
                      <span className="shrink-0 text-xs text-muted-foreground">{n === 0 ? "N/A" : `${n} degree${n === 1 ? "" : "s"}`}</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}
    </Sheet>
  );
}
