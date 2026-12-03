"use client";

import { createContext, useContext, useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { flushSync } from "react-dom";
import { CheckSquare, Pencil, Trash2, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Field, Input, Select } from "@/components/ui/field";
import { confirmDialog } from "@/components/ui/confirm";
import { safely } from "@/lib/form-action";
import type { BulkResult } from "@/lib/list-params";

type Selection = {
  on: boolean;
  setOn: (on: boolean) => void;
  ids: number[];
  selected: Set<number>;
  toggle: (id: number) => void;
  setAll: (all: boolean) => void;
};

const Ctx = createContext<Selection | null>(null);
const useSelection = () => {
  const s = useContext(Ctx);
  if (!s) throw new Error("Selection components must sit inside <SelectionProvider>.");
  return s;
};

/** Select mode for a list page: shared by the header (bulk buttons), the filter bar (Select button) and the table (checkboxes). */
export function SelectionProvider({ ids, initialOn = false, children }: { ids: number[]; initialOn?: boolean; children: React.ReactNode }) {
  const [on, setOnState] = useState(initialOn);
  const [selected, setSelected] = useState<Set<number>>(new Set());
  // When the rows change (paging, filtering, a refresh), only the ticks on rows still shown are kept.
  const [seenIds, setSeenIds] = useState(ids.join(","));
  if (seenIds !== ids.join(",")) {
    setSeenIds(ids.join(","));
    setSelected((prev) => new Set(ids.filter((id) => prev.has(id))));
  }
  const value: Selection = {
    on,
    setOn: (v) => {
      setOnState(v);
      if (!v) setSelected(new Set());
    },
    ids,
    selected,
    toggle: (id) =>
      setSelected((prev) => {
        const next = new Set(prev);
        if (next.has(id)) next.delete(id);
        else next.add(id);
        return next;
      }),
    setAll: (all) => setSelected(all ? new Set(ids) : new Set()),
  };
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

/** The "Select" / "Done" button at the far right of the filter bar. */
export function SelectToggle() {
  const s = useSelection();
  return (
    <Button type="button" variant={s.on ? "primary" : "secondary"} onClick={() => s.setOn(!s.on)}>
      {s.on ? <><X size={15} aria-hidden /> Done</> : <><CheckSquare size={15} aria-hidden /> Select</>}
    </Button>
  );
}

/** The first column: the row number normally, a tick box in select mode. */
export function SelectCell({ id, sr, label }: { id: number; sr: number; label: string }) {
  const s = useSelection();
  if (!s.on) return <>{sr}</>;
  return <input type="checkbox" checked={s.selected.has(id)} onChange={() => s.toggle(id)} aria-label={`Select ${label}`} className="h-4 w-4 cursor-pointer accent-[var(--brand)]" />;
}

/** The first column's heading: "Sr" normally, "select all on this page" in select mode. */
export function SelectHead() {
  const s = useSelection();
  if (!s.on) return <>Sr</>;
  const all = s.ids.length > 0 && s.selected.size === s.ids.length;
  return (
    <input
      type="checkbox"
      checked={all}
      ref={(el) => {
        if (el) el.indeterminate = s.selected.size > 0 && !all;
      }}
      onChange={() => s.setAll(!all)}
      aria-label={all ? "Deselect all" : "Select all on this page"}
      className="h-4 w-4 cursor-pointer accent-[var(--brand)]"
    />
  );
}

/** Shows `children` normally and `selecting` in select mode (e.g. Import/Export/Create ↔ Delete/Bulk edit). */
export function WhenSelecting({ selecting, children }: { selecting: React.ReactNode; children: React.ReactNode }) {
  return <>{useSelection().on ? selecting : children}</>;
}

/** `onlyWhen`: the field is off unless every ticked row has that value (e.g. college only when all are students). */
type OnlyWhen = { field: string; equals: string; reason: string };
export type BulkField =
  | { name: string; label: string; kind: "select"; options: { value: string; label: string }[]; noneLabel?: string; onlyWhen?: OnlyWhen }
  | { name: string; label: string; kind: "text"; onlyWhen?: OnlyWhen };

const KEEP = "__keep";

/**
 * In select mode, replaces the page's header buttons: how many are ticked, select all / deselect all, Delete and Bulk edit.
 * Bulk edit opens a dialog of fields; a field all ticked rows share shows that value, others show "Mixed". Only fields
 * the user changes are sent.
 */
export function BulkBar({
  noun,
  deleteWarning,
  values,
  fields,
  onDelete,
  onEdit,
  canDelete,
  canEdit,
}: {
  noun: { one: string; many: string };
  /** What else a delete removes, shown in the confirmation (e.g. a learner's leads and quotes). */
  deleteWarning?: string;
  /** Each row's current value per bulk field, as text ("" = not set). */
  values: Record<number, Record<string, string>>;
  fields: BulkField[];
  onDelete: (ids: number[]) => Promise<BulkResult>;
  onEdit: (ids: number[], patch: Record<string, string>) => Promise<BulkResult>;
  canDelete: boolean;
  canEdit: boolean;
}) {
  const s = useSelection();
  const router = useRouter();
  const [pending, start] = useTransition();
  const dialog = useRef<HTMLDialogElement>(null);
  const [opened, setOpened] = useState(0);
  // Leaving the page (the route stays mounted) must not leave the dialog open behind it.
  useEffect(() => {
    const el = dialog.current;
    return () => el?.close();
  }, []);
  const ids = [...s.selected];
  const n = ids.length;
  const label = `${n} ${n === 1 ? noun.one : noun.many}`;
  const fieldsNow = fields.map((f): BulkField & { disabledReason?: string } =>
    f.onlyWhen && ids.some((id) => values[id]?.[f.onlyWhen!.field] !== f.onlyWhen!.equals) ? { ...f, disabledReason: f.onlyWhen.reason } : f,
  );
  const usable = fieldsNow.filter((f) => !f.disabledReason);
  const all = s.ids.length > 0 && n === s.ids.length;

  const shared = (name: string) => {
    const vals = new Set(ids.map((id) => values[id]?.[name] ?? ""));
    return vals.size === 1 ? [...vals][0]! : null;
  };

  /** True when it worked (then select mode ends and the list reloads); otherwise the error is shown. */
  const done = (res: BulkResult, verb: "delete" | "update") => {
    if (!res.ok) {
      toast.error(res.error ?? `Could not ${verb}.`);
      return false;
    }
    const c = res.count ?? n;
    toast.success(`${c} ${c === 1 ? noun.one : noun.many} ${verb === "delete" ? "deleted" : "updated"}.`);
    s.setOn(false);
    router.refresh();
    return true;
  };

  return (
    <div className="flex flex-wrap items-center gap-2">
      <span className="text-sm font-semibold tabular-nums" aria-live="polite">{n ? `${label} selected` : "Tick the rows to change"}</span>
      <Button type="button" variant="secondary" size="sm" onClick={() => s.setAll(!all)}>{all ? "Deselect all" : "Select all"}</Button>
      {canEdit && (
        <Button
          type="button"
          variant="secondary"
          disabled={n === 0 || usable.length === 0 || pending}
          title={n === 0 ? "Tick some rows first" : usable.length === 0 ? "The ticked rows have nothing in common to edit" : undefined}
          onClick={() => {
            flushSync(() => setOpened((x) => x + 1));
            dialog.current?.showModal();
          }}
        >
          <Pencil size={15} aria-hidden /> Bulk edit
        </Button>
      )}
      {canDelete && (
        <Button
          type="button"
          variant="danger"
          disabled={n === 0 || pending}
          onClick={async () => {
            if (!(await confirmDialog({ title: `Delete ${label}?`, message: `${deleteWarning ? `${deleteWarning} ` : ""}This cannot be undone.`, confirmLabel: "Delete", danger: true }))) return;
            start(async () => {
              done(await safely(() => onDelete(ids)), "delete");
            });
          }}
        >
          <Trash2 size={15} aria-hidden /> {pending ? "Working…" : "Delete"}
        </Button>
      )}

      <dialog ref={dialog} className="m-auto w-[min(32rem,calc(100vw-2rem))] rounded-2xl border border-border bg-card p-0 text-foreground shadow-2xl backdrop:bg-black/50" aria-labelledby="bulk-title">
        {n > 0 && (
          <form
            key={`${opened}:${ids.join(",")}`}
            className="space-y-4 p-5"
            onSubmit={(e) => {
              e.preventDefault();
              const form = new FormData(e.currentTarget);
              const patch: Record<string, string> = {};
              for (const f of usable) {
                const v = String(form.get(f.name) ?? KEEP);
                if (v !== KEEP && (f.kind === "select" ? v !== shared(f.name) : v.trim() !== "")) patch[f.name] = v.trim();
              }
              if (Object.keys(patch).length === 0) {
                dialog.current?.close();
                return;
              }
              // The dialog stays open if the save is refused (e.g. a lost status without a reason), so nothing is retyped.
              start(async () => {
                if (done(await safely(() => onEdit(ids, patch)), "update")) dialog.current?.close();
              });
            }}
          >
            <div>
              <h2 id="bulk-title" className="text-lg font-bold">Edit {label}</h2>
              <p className="text-xs text-muted-foreground">Only the fields you change are saved. “Mixed” means the ticked rows differ; leave it to keep each one’s own value.</p>
            </div>
            {fieldsNow.map((f) => {
              const common = shared(f.name);
              if (f.kind === "text") {
                return (
                  <Field key={f.name} label={f.label} htmlFor={`bulk-${f.name}`} hint={f.disabledReason ?? (common === null ? "Mixed: leave empty to keep each one’s own value." : undefined)}>
                    <Input id={`bulk-${f.name}`} name={f.name} maxLength={200} disabled={!!f.disabledReason} placeholder={common === null ? "Mixed" : common} />
                  </Field>
                );
              }
              // A shared value that isn't offered (e.g. a closed batch) must not silently become the first option.
              const offered = common !== null && (common === "" ? !!f.noneLabel : f.options.some((o) => o.value === common));
              return (
                <Field key={f.name} label={f.label} htmlFor={`bulk-${f.name}`} hint={f.disabledReason}>
                  <Select id={`bulk-${f.name}`} name={f.name} defaultValue={offered ? common! : KEEP} disabled={!!f.disabledReason}>
                    {!offered && <option value={KEEP}>{common === null ? "Mixed — keep each one’s own" : "Keep as is"}</option>}
                    {f.noneLabel && <option value="">{f.noneLabel}</option>}
                    {f.options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                  </Select>
                </Field>
              );
            })}
            <div className="flex justify-end gap-2 border-t border-border pt-4">
              <Button type="button" variant="secondary" onClick={() => dialog.current?.close()}>Cancel</Button>
              <Button type="submit" disabled={pending} aria-busy={pending}>{pending ? "Saving…" : "Save changes"}</Button>
            </div>
          </form>
        )}
      </dialog>
    </div>
  );
}
