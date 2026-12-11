"use client";

import { NotebookPen, StickyNote } from "lucide-react";
import type { Title } from "@/components/leads/activity-form";
import { CardHead, DeleteActivity, EditActivity, EntryPopup, EntryRow, followUpInitial, FollowUpButton, Panel, type Entry, type Kind } from "@/components/leads/lead-cards";
import { MORE_WRAP, MoreList } from "@/components/leads/more-list";
import { formatDate, formatDateTime } from "@/lib/utils";

const SHOWN_NOTES = 5;
const writer = (n: Entry) => n.user ?? "Former user";
const unique = (list: string[]) => [...new Set(list)].sort((a, b) => a.localeCompare(b)).map((v): [string, string] => [v, v]);

/** Writer and date, then title with Edit and Delete; the row opens the whole note. */
function NoteRow({ leadId, n, titles, canLog, canDelete }: { leadId: number; n: Entry; titles: Title[]; canLog: boolean; canDelete: boolean }) {
  const by = `note by ${n.user ?? "a former user"}`;
  return (
    <EntryRow
      heading={<span className="text-xs font-semibold text-muted-foreground">{writer(n)}</span>}
      date={formatDate(n.createdAt)}
      line={<span className="text-base font-bold leading-snug">{n.title}</span>}
      openLabel={`View the ${by}: ${n.title}`}
      popupTitle="Note"
      popup={<EntryPopup title={n.title} meta={`${writer(n)} · ${formatDateTime(n.createdAt)}`} text={n.comment} />}
      actions={
        <>
          {canLog && <EditActivity leadId={leadId} id={n.id} what={by} types={[{ id: n.typeId ?? 0, name: n.kind ?? "Note", hasDate: false }]} titles={titles} initial={followUpInitial(n)} saved="Note updated" />}
          {canDelete && <DeleteActivity leadId={leadId} id={n.id} what={`the ${by}`} iconOnly />}
        </>
      }
    />
  );
}

/** The latest notes; the rest are in the "View more" popup. `taskOpen`: the Next Follow-up card then has no button, so it is here. */
export function NotesCard({ leadId, notes, kinds, titles, taskOpen, canLog, canDelete }: { leadId: number; notes: Entry[]; kinds: Kind[]; titles: Title[]; taskOpen: boolean; canLog: boolean; canDelete: boolean }) {
  const canAdd = canLog && kinds.length > 0;
  const rows = (list: Entry[]) => (
    <ul className="divide-y divide-border">
      {list.map((n) => <NoteRow key={n.id} leadId={leadId} n={n} titles={titles} canLog={canLog} canDelete={canDelete} />)}
    </ul>
  );
  return (
    <Panel id="notes" className="flex flex-col md:col-span-2 xl:col-span-1 xl:flex-1">
      {/* The Activity Log lines its end up with this block's (and the button under it). */}
      <div id="notes-body">
        <CardHead panel="notes" icon={NotebookPen} title="Notes" sub="Key information about this lead" action={taskOpen && canAdd && <FollowUpButton leadId={leadId} kinds={kinds} titles={titles} compact />} />
        {notes.length === 0 ? (
          <div className="flex flex-col items-center gap-1 px-2 py-6 text-center">
            <StickyNote size={28} className="mb-1 text-muted-foreground" aria-hidden />
            <p className="text-sm font-semibold">No notes yet.</p>
            {canAdd && <p className="max-w-xs text-sm text-muted-foreground">Add one with the Follow-up button.</p>}
          </div>
        ) : rows(notes.slice(0, SHOWN_NOTES))}
      </div>
      <div className={MORE_WRAP} data-all={notes.length <= SHOWN_NOTES || undefined}>
        <MoreList
          title="Notes"
          items={notes}
          text={(n) => `${writer(n)} ${n.title} ${n.comment ?? ""}`}
          filters={[
            { label: "Filter by title", all: "All titles", options: unique(notes.map((n) => n.title)), is: (n, v) => n.title === v },
            { label: "Filter by writer", all: "All writers", options: unique(notes.map(writer)), is: (n, v) => writer(n) === v },
          ]}
        >
          {rows}
        </MoreList>
      </div>
    </Panel>
  );
}
