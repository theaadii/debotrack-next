"use client";

import { useId, useRef, useState } from "react";
import { CalendarDays, ChevronLeft, ChevronRight, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { nextRange } from "@/lib/list-params";
import { controlClass } from "./control";
import { DAYS, MONTHS, iso, parts, shown, todayIso } from "./date-input";

/**
 * One field for a date range: pick the start, then the end, in the same calendar. Posts yyyy-mm-dd under `fromName` and
 * `toName` (empty = no limit on that side), so it replaces a pair of DateInputs without changing the URL.
 */
export function DateRangeInput({
  id,
  fromName = "from",
  toName = "to",
  defaultFrom = "",
  defaultTo = "",
  placeholder = "Any date",
  ...aria
}: {
  id?: string;
  fromName?: string;
  toName?: string;
  defaultFrom?: string;
  defaultTo?: string;
  placeholder?: string;
  "aria-label"?: string;
}) {
  const [from, setFrom] = useState(defaultFrom);
  const [to, setTo] = useState(defaultTo);
  const [open, setOpen] = useState(false);
  const [hover, setHover] = useState("");
  const [today, setToday] = useState("");
  const [view, setView] = useState<[number, number]>([2000, 0]);
  const [pos, setPos] = useState<React.CSSProperties>({});
  const button = useRef<HTMLButtonElement>(null);
  const pop = useRef<HTMLDivElement>(null);
  const grid = useRef<HTMLDivElement>(null);
  const popId = useId();

  const place = () => {
    const r = button.current!.getBoundingClientRect();
    const up = window.innerHeight - r.bottom < 380 && r.top > 380;
    setPos({ left: Math.max(8, Math.min(r.left, window.innerWidth - 296)), top: up ? "auto" : r.bottom + 4, bottom: up ? window.innerHeight - r.top + 4 : "auto" });
  };

  const [y, m] = view;
  const first = (new Date(Date.UTC(y, m, 1)).getUTCDay() + 6) % 7; // Monday first
  const days = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  const go = (delta: number) => setView(([yy, mm]) => {
    const t = mm + delta;
    return [yy + Math.floor(t / 12), ((t % 12) + 12) % 12];
  });
  const pick = (v: string) => {
    const r = nextRange(from, to, v);
    setFrom(r.from);
    setTo(r.to);
    if (r.to) {
      pop.current?.hidePopover();
      button.current?.focus();
    }
  };
  // While the end is still to be picked, the days between the start and the pointer / focused day are shaded as a preview.
  const end = to || (hover >= from ? hover : "");
  const arrows = (e: React.KeyboardEvent, i: number) => {
    const step = ({ ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 } as Record<string, number>)[e.key];
    if (!step) return;
    e.preventDefault();
    grid.current?.querySelectorAll<HTMLButtonElement>("[data-day]")[i + step]?.focus();
  };

  return (
    <div className="relative flex w-full items-center">
      <input type="hidden" name={fromName} value={from} />
      <input type="hidden" name={toName} value={to} />
      <button
        ref={button}
        type="button"
        id={id}
        popoverTarget={popId}
        onClick={() => place()}
        aria-haspopup="dialog"
        aria-expanded={open}
        {...aria}
        className={cn(controlClass, "flex items-center justify-between gap-2 pr-2.5 text-left", !from && "text-muted-foreground")}
      >
        <span className="truncate tabular-nums">{from ? `${shown(from)} to ${to ? shown(to) : "…"}` : placeholder}</span>
        <CalendarDays size={16} aria-hidden className="shrink-0 opacity-70" />
      </button>
      {from && (
        <button type="button" onClick={() => { setFrom(""); setTo(""); }} aria-label="Clear the date range" className="absolute right-9 rounded-full p-1 text-muted-foreground hover:bg-muted hover:text-foreground">
          <X size={14} />
        </button>
      )}
      <div
        ref={pop}
        id={popId}
        popover="auto"
        role="dialog"
        aria-label="Choose a date range"
        // Inside a wrapping <label> (the filter panel) a click on blank space would re-click the trigger and close the popover.
        // Keep in sync: label-click workaround, also in select.tsx and date-input.tsx.
        onClick={(e) => e.preventDefault()}
        onToggle={(e) => {
          setOpen(e.newState === "open");
          if (e.newState !== "open") return setHover("");
          place();
          setToday(todayIso());
          const p = parts(from) ?? parts(todayIso())!;
          setView([p[0], p[1] - 1]);
        }}
        style={{ position: "fixed", right: "auto", margin: 0, ...pos }}
        className="w-72 rounded-xl border border-border bg-card p-3 text-sm text-foreground shadow-xl"
      >
        <div className="mb-1 flex items-center justify-between">
          <button type="button" onClick={() => go(-1)} aria-label="Previous month" className="rounded-full p-1.5 hover:bg-muted"><ChevronLeft size={16} /></button>
          <span className="font-semibold">{MONTHS[m]} {y}</span>
          <button type="button" onClick={() => go(1)} aria-label="Next month" className="rounded-full p-1.5 hover:bg-muted"><ChevronRight size={16} /></button>
        </div>
        <p className="mb-2 text-center text-xs text-muted-foreground" aria-live="polite">{from && !to ? "Now pick the end date" : "Pick the start date, then the end date"}</p>
        <div ref={grid} className="grid grid-cols-7 gap-y-0.5 text-center text-xs" onMouseLeave={() => setHover("")}>
          {DAYS.map((d) => <span key={d} className="py-1 font-semibold text-muted-foreground">{d}</span>)}
          {Array.from({ length: first }, (_, i) => <span key={`e${i}`} />)}
          {Array.from({ length: days }, (_, i) => {
            const v = iso(y, m, i + 1);
            const edge = v === from || v === to;
            const inside = !!from && !!end && v > from && v < end;
            return (
              <button
                key={v}
                type="button"
                data-day
                onClick={() => pick(v)}
                onMouseEnter={() => setHover(v)}
                onFocus={() => setHover(v)}
                onKeyDown={(e) => arrows(e, i)}
                aria-label={shown(v)}
                aria-pressed={edge}
                className={cn(
                  "py-1.5 tabular-nums transition-colors hover:bg-muted",
                  inside ? "rounded-none bg-brand-tint" : "rounded-lg",
                  v === today && "font-bold text-brand",
                  edge && "bg-brand font-semibold text-brand-foreground hover:bg-brand",
                )}
              >
                {i + 1}
              </button>
            );
          })}
        </div>
        <div className="mt-2 flex justify-end border-t border-border pt-2 text-xs font-semibold">
          <button type="button" onClick={() => { setFrom(""); setTo(""); }} className="rounded-full px-2 py-1 text-muted-foreground hover:bg-muted">Clear</button>
        </div>
      </div>
    </div>
  );
}
