import type { LucideIcon } from "lucide-react";
import { CalendarClock, CalendarPlus, CalendarSync, Check, Pencil, Plus, Route, Trash2, X } from "lucide-react";
import { ActivityForm, type ActivityInitial, type Title } from "@/components/leads/activity-form";
import { RescheduleForm } from "@/components/leads/reschedule-form";
import { StageBadge } from "@/components/stage-badge";
import { Button } from "@/components/ui/button";
import { ConfirmButton } from "@/components/confirm-button";
import { Card, CardTitle } from "@/components/ui/card";
import { Sheet } from "@/components/ui/sheet";
import { cn, formatDate, formatDateTime, istDayOf } from "@/lib/utils";
import type { getLeadActivities } from "@/server/leads";
import { addActivityAction, deleteActivityFormAction, rescheduleActivityAction, toggleActivityFormAction, updateActivityAction } from "@/app/(app)/leads/actions";

export type Entry = Awaited<ReturnType<typeof getLeadActivities>>[number];
export type Kind = { id: number; name: string; hasDate: boolean };
type Stage = { id: number; name: string; kind: "open" | "won" | "lost" };

/** A card of the lead page: a labelled region, so the headings below it are reachable by landmark. */
export function Panel({ id, area, className, children }: { id: string; area: string; className?: string; children: React.ReactNode }) {
  return (
    <Card id={id} role="region" aria-labelledby={`${id}-title`} data-area={area} className={cn("min-w-0 scroll-mt-4", className)}>
      {children}
    </Card>
  );
}

/** Icon tile, title and a line under it; `badge` sits right after the title, `action` at the far right. Every card starts the same way. */
export function CardHead({ panel, icon: Icon, title, sub, badge, action }: { panel: string; icon: LucideIcon; title: string; sub: string; badge?: React.ReactNode; action?: React.ReactNode }) {
  return (
    <div className="mb-3 flex items-start gap-3">
      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-brand-tint text-brand" aria-hidden>
        <Icon size={18} />
      </span>
      <div className="min-w-0 flex-1">
        {badge ? (
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <CardTitle id={`${panel}-title`} className="leading-tight">{title}</CardTitle>
            {badge}
          </div>
        ) : (
          <CardTitle id={`${panel}-title`} className="leading-tight">{title}</CardTitle>
        )}
        <p className="mt-0.5 text-xs text-muted-foreground">{sub}</p>
      </div>
      {action && <div className="flex shrink-0 items-center gap-2">{action}</div>}
    </div>
  );
}

// ---------------------------------------------------------------- lead progress

/** The pipeline's open stages in order, then where it ended: Won, or Lost for a lost lead. */
export function ProgressCard({ stages, current }: { stages: Stage[]; current: Stage }) {
  const end = current.kind === "open" ? stages.find((s) => s.kind === "won") : current;
  const steps = [...stages.filter((s) => s.kind === "open"), ...(end ? [end] : [])];
  const at = steps.findIndex((s) => s.id === current.id);
  const lost = current.kind === "lost";
  return (
    <Panel id="lead-progress" area="progress">
      <CardHead panel="lead-progress" icon={Route} title="Lead Progress" sub="Where this lead is in the pipeline" action={<StageBadge name={current.name} kind={current.kind} />} />
      <ol className="flex pt-1">
        {steps.map((s, i) => {
          const state = i < at ? "done" : i === at ? "current" : "todo";
          return (
            <li key={s.id} aria-current={state === "current" ? "step" : undefined} className="relative flex min-w-0 flex-1 flex-col items-center gap-2 text-center">
              {i > 0 && <span aria-hidden className={cn("absolute right-1/2 top-3 h-0.5 w-full -translate-y-1/2", i <= at ? "bg-brand" : "bg-border")} />}
              <span
                aria-hidden
                className={cn(
                  "relative z-10 flex h-6 w-6 items-center justify-center rounded-full border-2",
                  state === "todo" && "border-border bg-card",
                  state === "done" && "border-brand bg-brand text-brand-foreground",
                  state === "current" && (lost ? "border-danger bg-danger text-white dark:text-[#0a0a0a]" : current.kind === "won" ? "border-brand bg-brand text-brand-foreground" : "border-brand bg-card ring-4 ring-brand-tint"),
                )}
              >
                {state === "done" || (state === "current" && current.kind === "won") ? <Check size={14} strokeWidth={3} /> : state === "current" && lost ? <X size={14} strokeWidth={3} /> : state === "current" ? <span className="h-2 w-2 rounded-full bg-brand" /> : null}
              </span>
              <span className={cn("max-w-full break-words px-1 text-xs", state === "current" ? "font-semibold text-foreground" : state === "done" ? "text-foreground" : "text-muted-foreground")}>
                <span className="sr-only">{state === "done" ? "Completed: " : state === "current" ? "Current stage: " : "Not reached: "}</span>
                {s.name}
              </span>
            </li>
          );
        })}
      </ol>
    </Panel>
  );
}

// ---------------------------------------------------------------- next follow-up

const WHEN = { overdue: "Overdue", today: "Today", upcoming: "Upcoming" } as const;
const whenTone = (w: Entry["when"]) => (w === "overdue" ? "text-danger" : w === "today" ? "text-brand" : "text-muted-foreground");

/** "Mark done" for one task: a plain form, so it works before the page has loaded its scripts. `compact`: the icon alone, for a row. */
function MarkDone({ id, leadId, what, compact }: { id: number; leadId: number; what: string; compact?: boolean }) {
  return (
    <form action={toggleActivityFormAction.bind(null, id, leadId, true)}>
      <Button type="submit" variant={compact ? "ghost" : "primary"} size={compact ? "icon" : "md"} className={compact ? "text-brand" : "w-full"} aria-label={`Mark done: ${what}`} title={compact ? "Mark done" : undefined}>
        <Check size={15} aria-hidden />{!compact && " Mark done"}
      </Button>
    </form>
  );
}

/** A note or task opened in full: its title large, who and when small, then the description. */
export function EntryPopup({ title, meta, text }: { title: string; meta: string; text: string | null }) {
  return (
    <>
      <p className="break-words text-xl font-bold leading-tight">{title}</p>
      <p className="mt-1 text-xs tabular-nums text-muted-foreground">{meta}</p>
      <p className="mt-4 whitespace-pre-wrap break-words text-sm leading-6">{text}</p>
    </>
  );
}

/**
 * One note or task in a card: heading and date, then a line of text and the icon buttons. Clicking anywhere else on the row
 * opens it in full: the opening button lies under the text, so the icons stay buttons of their own.
 */
export function EntryRow({ heading, date, line, openLabel, popupTitle, popup, actions }: { heading: React.ReactNode; date: React.ReactNode; line: React.ReactNode; openLabel: string; popupTitle: string; popup: React.ReactNode; actions: React.ReactNode }) {
  return (
    <li className="relative py-2.5">
      <Sheet label={null} labelText={openLabel} title={popupTitle} position="center" wide variant="ghost" size="sm" triggerClassName="absolute -left-2 top-0 h-full w-[calc(100%+1rem)] rounded-lg hover:translate-y-0 hover:bg-muted/60 active:translate-y-0">
        {popup}
      </Sheet>
      <div className="pointer-events-none relative grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3">
        <p className="truncate">{heading}</p>
        <p className="justify-self-end text-xs tabular-nums text-muted-foreground">{date}</p>
        <div className="line-clamp-2 min-w-0 break-words">{line}</div>
        <div className="pointer-events-auto -mr-2 flex justify-self-end">{actions}</div>
      </div>
    </li>
  );
}

/** "Follow-up": one popup for a note or a task. `kinds`: what may be added (only notes while a task is open). */
export function FollowUpButton({ leadId, kinds, titles, compact }: { leadId: number; kinds: Kind[]; titles: Title[]; compact?: boolean }) {
  const Icon = compact ? Plus : CalendarPlus;
  return (
    <Sheet label={<><Icon size={compact ? 14 : 15} aria-hidden /> Follow-up</>} title="Follow-up" position="center" wide variant={compact ? "secondary" : "primary"} size={compact ? "sm" : undefined} triggerClassName={compact ? undefined : "w-full"}>
      <ActivityForm action={addActivityAction.bind(null, leadId)} types={kinds} titles={titles} />
    </Sheet>
  );
}

/** "Edit" for one task or note: the same form as adding, filled in, in its own popup. `types`: the kinds to choose from (a note keeps its own). */
export function EditActivity({ leadId, id, what, types, titles, initial, saved }: { leadId: number; id: number; what: string; types: Kind[]; titles?: Title[]; initial: ActivityInitial; saved: string }) {
  return (
    <Sheet label={<Pencil size={15} aria-hidden />} labelText={`Edit: ${what}`} title={initial.startsAt ? "Edit follow-up" : "Edit note"} position="center" wide={!initial.startsAt} variant="ghost" size="icon">
      <ActivityForm action={updateActivityAction.bind(null, leadId, id)} types={types} titles={titles} initial={initial} saved={saved} submit="Save changes" />
    </Sheet>
  );
}
/** "Delete" for one note or follow-up, behind an "Are you sure?". Shown only to people with "Delete notes and follow-ups". */
export function DeleteActivity({ leadId, id, what, iconOnly }: { leadId: number; id: number; what: string; iconOnly?: boolean }) {
  return (
    <form action={deleteActivityFormAction.bind(null, id, leadId)}>
      <ConfirmButton message={`Delete ${what}? This can't be undone.`} variant="ghost" size={iconOnly ? "icon" : "sm"} className="text-danger" aria-label={`Delete ${what}`}><Trash2 size={iconOnly ? 15 : 13} aria-hidden />{!iconOnly && " Delete"}</ConfirmButton>
    </form>
  );
}
/** "Reschedule" for one open task: moves it to another day (the same entry, no new one). */
function RescheduleActivity({ leadId, a }: { leadId: number; a: Entry }) {
  return (
    <Sheet label={<CalendarSync size={15} aria-hidden />} labelText={`Reschedule: ${a.title}`} title="Reschedule follow-up" position="center" variant="ghost" size="icon">
      <RescheduleForm action={rescheduleActivityAction.bind(null, leadId, a.id)} current={istDayOf(a.startsAt!)} />
    </Sheet>
  );
}
export const followUpInitial = (a: Entry): ActivityInitial => ({ typeId: a.typeId, startsAt: a.startsAt ? istDayOf(a.startsAt) : "", title: a.title, comment: a.comment ?? "" });

/** The earliest open task (overdue ones first), then any others planned after it. `open` is sorted, earliest first. */
export function FollowUpCard({ leadId, open, kinds, titles, canLog, canDelete }: { leadId: number; open: Entry[]; kinds: Kind[]; titles: Title[]; canLog: boolean; canDelete: boolean }) {
  const [next, ...later] = open;
  const canPlan = canLog && kinds.length > 0;
  const dated = kinds.filter((k) => k.hasDate); // an open task can't be turned into a note
  const when = next?.when ?? "upcoming";
  // `also`: one planned after the next one, so it says if it is due and carries its own "Mark done".
  const row = (a: Entry, also?: boolean) => (
    <EntryRow
      key={a.id}
      heading={<span className="text-base font-bold">{a.title}</span>}
      date={<span className={cn("font-semibold", whenTone(a.when))}>{formatDate(a.startsAt)}{also && a.when !== "upcoming" && ` · ${WHEN[a.when!]}`}</span>}
      line={<span className="text-sm text-muted-foreground">{a.comment}</span>}
      openLabel={`View the task: ${a.title}`}
      popupTitle="Follow-up"
      popup={<EntryPopup title={a.title} meta={`Planned for ${formatDate(a.startsAt)} · added by ${a.user ?? "a former user"} on ${formatDateTime(a.createdAt)}`} text={a.comment} />}
      actions={
        <>
          {also && canLog && <MarkDone id={a.id} leadId={leadId} what={a.title} compact />}
          {canLog && <RescheduleActivity leadId={leadId} a={a} />}
          {canPlan && <EditActivity key={a.id} leadId={leadId} id={a.id} what={a.title} types={dated} titles={titles} initial={followUpInitial(a)} saved="Follow-up updated" />}
          {canDelete && <DeleteActivity leadId={leadId} id={a.id} what={`follow-up: ${a.title}`} iconOnly />}
        </>
      }
    />
  );
  return (
    <Panel id="next-follow-up" area="followup">
      <CardHead
        panel="next-follow-up"
        icon={CalendarClock}
        title="Next Follow-up"
        sub={next ? "The earliest one still open" : canPlan ? "Add a note or a task to keep the lead warm." : "No task is planned."}
        badge={
          <span className={cn("rounded-full px-2.5 py-0.5 text-xs font-semibold", next ? (when === "overdue" ? "bg-danger/10 text-danger" : when === "today" ? "bg-brand-tint text-brand" : "bg-muted text-muted-foreground") : "bg-muted text-muted-foreground")}>
            {next ? WHEN[when] : "Not scheduled"}
          </span>
        }
      />
      {next && (
        <>
          <ul>{row(next)}</ul>
          {canLog && <div className="mt-2"><MarkDone id={next.id} leadId={leadId} what={next.title} /></div>}
          {later.length > 0 && (
            <div className="mt-4 border-t border-border pt-3">
              <h3 className="text-xs font-semibold text-muted-foreground">Also planned</h3>
              <ul className="divide-y divide-border">{later.slice(0, 3).map((a) => row(a, true))}</ul>
              {later.length > 3 && <a href="#activity-log" className="mt-1 inline-block text-xs font-semibold text-brand hover:underline">+{later.length - 3} more in the Activity Log</a>}
            </div>
          )}
        </>
      )}
      {/* Hidden, not removed, while a task is open: the form that has just saved one stays to say so and close. */}
      {canPlan && <div className={next ? "hidden" : undefined}><FollowUpButton leadId={leadId} kinds={kinds} titles={titles} /></div>}
    </Panel>
  );
}

// ---------------------------------------------------------------- notes and tasks

/** Notes are a person's entries with no day planned; the dated ones are tasks. */
export const isNote = (a: Entry) => a.type === "user" && !a.startsAt;
export const isOpenFollowUp = (a: Entry) => a.type === "user" && !!a.startsAt && !a.done;
