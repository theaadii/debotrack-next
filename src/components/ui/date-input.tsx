"use client";

import { useEffect, useId, useRef, useState } from "react";
import { CalendarDays, ChevronLeft, ChevronRight, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { controlClass } from "./control";

export const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
export const DAYS = ["Mo", "Tu", "We", "Th", "Fr", "Sa", "Su"];

const pad = (n: number) => String(n).padStart(2, "0");
export const iso = (y: number, m: number, d: number) => `${y}-${pad(m + 1)}-${pad(d)}`;
export const parts = (v: string) => (/^\d{4}-\d{2}-\d{2}$/.test(v) ? v.split("-").map(Number) as [number, number, number] : null);
export const shown = (v: string) => {
  const p = parts(v);
  return p ? `${pad(p[2])}-${pad(p[1])}-${p[0]}` : "";
};
/** Today in India (the team's time zone), as yyyy-mm-dd: worked out in the browser, never on the server. */
export const todayIso = () => new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });

/**
 * The app's date field. Posts yyyy-mm-dd under `name` (like <input type="date">), shows dd-mm-yyyy, and picks from a
 * calendar in the browser's top layer (above dialogs). `defaultValue` for forms, or `value` + `onChange` when controlled.
 */
export function DateInput({
  name,
  id,
  defaultValue = "",
  value,
  onChange,
  disabled,
  className,
  placeholder = "dd-mm-yyyy",
  clearable = true,
  ...aria
}: {
  name?: string;
  id?: string;
  defaultValue?: string;
  value?: string;
  onChange?: (value: string) => void;
  disabled?: boolean;
  className?: string;
  placeholder?: string;
  clearable?: boolean;
  "aria-invalid"?: boolean;
  "aria-describedby"?: string;
  "aria-label"?: string;
}) {
  const controlled = value !== undefined;
  const [own, setOwn] = useState(defaultValue);
  const current = controlled ? value : own;
  const hidden = useRef<HTMLInputElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const pop = useRef<HTMLDivElement>(null);
  const popId = useId();
  const [view, setView] = useState<[number, number]>([2000, 0]);
  const [pos, setPos] = useState<React.CSSProperties>({});

  // React resets a form after every action: go back to the starting date with it.
  useEffect(() => {
    const f = hidden.current?.form;
    if (!f || controlled) return;
    const onReset = () => setTimeout(() => setOwn(defaultValue));
    f.addEventListener("reset", onReset);
    return () => f.removeEventListener("reset", onReset);
  }, [controlled, defaultValue]);

  const set = (v: string) => {
    if (!controlled) setOwn(v);
    onChange?.(v);
    // Let anything listening to the form (e.g. "unsaved changes") know.
    hidden.current?.dispatchEvent(new Event("change", { bubbles: true }));
  };

  const place = () => {
    const r = button.current!.getBoundingClientRect();
    const up = window.innerHeight - r.bottom < 340 && r.top > 340;
    setPos({ left: Math.max(8, Math.min(r.left, window.innerWidth - 296)), top: up ? "auto" : r.bottom + 4, bottom: up ? window.innerHeight - r.top + 4 : "auto" });
  };

  const [y, m] = view;
  const first = (new Date(Date.UTC(y, m, 1)).getUTCDay() + 6) % 7; // Monday first
  const days = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  const today = typeof window === "undefined" ? "" : todayIso();
  const go = (delta: number) => setView(([yy, mm]) => {
    const t = mm + delta;
    return [yy + Math.floor(t / 12), ((t % 12) + 12) % 12];
  });
  const pick = (v: string) => {
    set(v);
    pop.current?.hidePopover();
    button.current?.focus();
  };

  return (
    <div className={cn("relative flex w-full items-center", className)}>
      <input ref={hidden} type="hidden" name={name} value={current} />
      <button
        ref={button}
        type="button"
        id={id}
        disabled={disabled}
        popoverTarget={popId}
        onClick={() => place()}
        aria-haspopup="dialog"
        {...aria}
        className={cn(controlClass, "flex items-center justify-between gap-2 pr-2.5 text-left", !current && "text-muted-foreground")}
      >
        <span className="tabular-nums">{shown(current) || placeholder}</span>
        <CalendarDays size={16} aria-hidden className="shrink-0 opacity-70" />
      </button>
      {clearable && current && !disabled && (
        <button type="button" onClick={() => set("")} aria-label="Clear the date" className="absolute right-9 rounded-full p-1 text-muted-foreground hover:bg-muted hover:text-foreground">
          <X size={14} />
        </button>
      )}
      <div
        ref={pop}
        id={popId}
        popover="auto"
        role="dialog"
        aria-label="Choose a date"
        // Inside a wrapping <label> (the filter panel) a click on blank space would re-click the trigger and close the popover.
        // Keep in sync: label-click workaround, also in select.tsx and date-range-input.tsx.
        onClick={(e) => e.preventDefault()}
        onToggle={(e) => {
          if (e.newState !== "open") return;
          place();
          const p = parts(current) ?? parts(todayIso())!;
          setView([p[0], p[1] - 1]);
        }}
        style={{ position: "fixed", right: "auto", margin: 0, ...pos }}
        className="w-72 rounded-xl border border-border bg-card p-3 text-sm text-foreground shadow-xl"
      >
        <div className="mb-2 flex items-center justify-between">
          <button type="button" onClick={() => go(-1)} aria-label="Previous month" className="rounded-full p-1.5 hover:bg-muted"><ChevronLeft size={16} /></button>
          <span className="font-semibold">{MONTHS[m]} {y}</span>
          <button type="button" onClick={() => go(1)} aria-label="Next month" className="rounded-full p-1.5 hover:bg-muted"><ChevronRight size={16} /></button>
        </div>
        <div className="grid grid-cols-7 gap-0.5 text-center text-xs">
          {DAYS.map((d) => <span key={d} className="py-1 font-semibold text-muted-foreground">{d}</span>)}
          {Array.from({ length: first }, (_, i) => <span key={`e${i}`} />)}
          {Array.from({ length: days }, (_, i) => {
            const v = iso(y, m, i + 1);
            return (
              <button
                key={v}
                type="button"
                onClick={() => pick(v)}
                aria-label={shown(v)}
                aria-pressed={v === current}
                className={cn(
                  "rounded-lg py-1.5 tabular-nums hover:bg-muted",
                  v === today && "font-bold text-brand",
                  v === current && "bg-brand font-semibold text-brand-foreground hover:bg-brand",
                )}
              >
                {i + 1}
              </button>
            );
          })}
        </div>
        <div className="mt-2 flex justify-between border-t border-border pt-2 text-xs font-semibold">
          <button type="button" onClick={() => pick(todayIso())} className="rounded-full px-2 py-1 text-brand hover:bg-muted">Today</button>
          {clearable && <button type="button" onClick={() => pick("")} className="rounded-full px-2 py-1 text-muted-foreground hover:bg-muted">Clear</button>}
        </div>
      </div>
    </div>
  );
}
