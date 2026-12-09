import { Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/field";
import { ConfirmButton } from "@/components/confirm-button";
import { FreshOnVisit } from "@/components/fresh-on-visit";

/** A Settings card for a plain list of names: rename or delete each row, add a new one at the bottom. */
export function NameListCard({
  title,
  hint,
  noun,
  rows,
  save,
  del,
  deleteNote,
  maxLength = 60,
}: {
  title: string;
  hint: string;
  /** "source", "degree"… for labels and the confirmation. */
  noun: string;
  rows: { id: number; name: string }[];
  save: (id: number | null, form: FormData) => Promise<void>;
  del: (id: number) => Promise<void>;
  /** What deleting does to records that use it. */
  deleteNote: string;
  maxLength?: number;
}) {
  return (
    <FreshOnVisit>
    <Card>
      <CardTitle className="mb-1">{title}</CardTitle>
      <p className="mb-3 text-xs text-muted-foreground">{hint}</p>
      <ul className="thin-scroll max-h-[28rem] space-y-2 overflow-y-auto pr-1">
        {rows.map((r) => (
          <li key={r.id} className="flex items-center gap-2">
            <form action={save.bind(null, r.id)} className="flex flex-1 items-center gap-2">
              <Input name="name" defaultValue={r.name} aria-label={`${title}: ${r.name}`} maxLength={maxLength} />
              <Button type="submit" variant="secondary" size="sm">Save</Button>
            </form>
            <form action={del.bind(null, r.id)}>
              <ConfirmButton message={`Delete ${r.name}? ${deleteNote}`} variant="ghost" size="icon" aria-label={`Delete ${r.name}`}><Trash2 size={16} /></ConfirmButton>
            </form>
          </li>
        ))}
      </ul>
      <form action={save.bind(null, null)} className="mt-3 flex items-center gap-2 border-t border-border pt-3">
        <Input name="name" placeholder={`Add a ${noun}…`} aria-label={`Add a ${noun}`} maxLength={maxLength} />
        <Button type="submit" size="sm">Add</Button>
      </form>
    </Card>
    </FreshOnVisit>
  );
}
