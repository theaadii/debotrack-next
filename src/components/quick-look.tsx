"use client";

import Link from "next/link";
import { Info, Mail, MapPin, GraduationCap, Phone, UserRound } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { niceName } from "@/lib/utils";

export type QuickLookData = {
  id: number;
  name: string;
  phone?: string | null;
  email?: string | null;
  /** The learner's lead, when the list is of leads: adds an "Open lead" button. */
  leadId?: number;
  college?: string | null;
  /** Branch · year for a student, work designation · experience for a professional. */
  detail?: string | null;
  city?: string | null;
  owner?: string | null;
  added?: string | null;
  badge?: React.ReactNode;
  /** Small facts shown as a row of numbers, e.g. enquiries. */
  stats?: { label: string; value: string }[];
  canCreateEnquiry?: boolean;
  /** False when the role can't open learner profiles (no learners.view): the link would only end on the "no access" page. */
  canOpenProfile?: boolean;
};

/**
 * Wraps a learner's name in a list. Hover (mouse) or tap the info icon (touch) to peek at their details
 * without leaving the page; Esc or a click elsewhere closes it. Everything shown is already on the row, so nothing is fetched.
 */
export function QuickLook({ data, children }: { data: QuickLookData; children: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLSpanElement>(null);
  const card = useRef<HTMLDivElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

  // Positions the card from its measured size (not a guessed height): below the trigger when it fits, else above, else clamped
  // inside the viewport with the card scrolling internally. Always fully on screen, so the buttons never need a page scroll.
  function reposition() {
    const a = root.current, c = card.current;
    if (!a || !c) return;
    const r = a.getBoundingClientRect(), m = 8, vw = window.innerWidth, vh = window.innerHeight;
    c.style.maxHeight = `${vh - 2 * m}px`;
    const h = c.offsetHeight, w = c.offsetWidth;
    const below = vh - r.bottom - 2 * m, above = r.top - 2 * m;
    const top = h <= below ? r.bottom + m : h <= above ? r.top - m - h : Math.min(Math.max(r.bottom + m, m), vh - m - h);
    c.style.top = `${Math.max(m, top)}px`;
    c.style.left = `${Math.max(m, Math.min(r.left, vw - w - m))}px`;
  }

  function show() {
    clearTimeout(timer.current);
    setOpen(true);
  }
  const hide = (delay = 150) => {
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setOpen(false), delay);
  };

  // The card sits on <body>, so leaving the page (which stays mounted, hidden) has to close it.
  useEffect(
    () => () => {
      clearTimeout(timer.current);
      setOpen(false);
    },
    [],
  );

  useLayoutEffect(() => {
    if (!open) return;
    reposition();
    window.addEventListener("resize", reposition);
    return () => window.removeEventListener("resize", reposition);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    // The card is portalled to <body>, so it isn't inside `root`: a press on its buttons must not close it before the click lands.
    const onDown = (e: PointerEvent) => !root.current?.contains(e.target as Node) && !card.current?.contains(e.target as Node) && setOpen(false);
    const onScroll = (e: Event) => !card.current?.contains(e.target as Node) && setOpen(false);
    document.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onDown);
    window.addEventListener("scroll", onScroll, true);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", onDown);
      window.removeEventListener("scroll", onScroll, true);
    };
  }, [open]);

  const place = [data.college, data.detail].filter(Boolean);

  return (
    <span
      ref={root}
      className="relative flex items-center gap-1.5"
      onMouseEnter={(e) => e.nativeEvent instanceof MouseEvent && window.matchMedia("(hover: hover)").matches && (clearTimeout(timer.current), (timer.current = setTimeout(show, 350)))}
      onMouseLeave={() => hide()}
    >
      {children}
      <button type="button" onClick={() => (open ? setOpen(false) : show())} aria-label={`Quick look: ${data.name}`} aria-expanded={open} className="shrink-0 rounded-full p-1 text-muted-foreground hover:text-brand focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand">
        <Info size={15} aria-hidden />
      </button>

      {open && createPortal(
        <div
          ref={card}
          role="dialog"
          aria-label={`${data.name}, quick look`}
          style={{ width: "min(21rem, calc(100vw - 1rem))" }}
          onMouseEnter={() => clearTimeout(timer.current)}
          onMouseLeave={() => hide()}
          className="fixed top-0 left-0 z-[100] overflow-y-auto rounded-2xl border border-border bg-card p-4 text-sm text-foreground shadow-xl [animation:login-fade_0.15s_ease-out_both]"
        >
          <div className="min-w-0">
            <p className="truncate font-bold">{niceName(data.name)}</p>
            {data.badge && <div className="mt-1">{data.badge}</div>}
          </div>

          <ul className="mt-3 space-y-1.5 text-[13px]">
            {data.phone && <li className="flex items-center gap-2"><Phone size={14} className="shrink-0 text-muted-foreground" aria-hidden /><a href={`tel:${data.phone}`} className="tabular-nums hover:text-brand hover:underline">{data.phone}</a></li>}
            {data.email && <li className="flex items-center gap-2"><Mail size={14} className="shrink-0 text-muted-foreground" aria-hidden /><a href={`mailto:${data.email}`} className="truncate hover:text-brand hover:underline">{data.email}</a></li>}
            {place.length > 0 && <li className="flex items-start gap-2"><GraduationCap size={14} className="mt-0.5 shrink-0 text-muted-foreground" aria-hidden /><span>{place.map((p, i) => <span key={i} className={i ? "block text-muted-foreground" : "block"}>{p}</span>)}</span></li>}
            {data.city && <li className="flex items-center gap-2"><MapPin size={14} className="shrink-0 text-muted-foreground" aria-hidden />{data.city}</li>}
            {data.owner && <li className="flex items-center gap-2"><UserRound size={14} className="shrink-0 text-muted-foreground" aria-hidden />Counsellor: {data.owner}</li>}
          </ul>

          {data.stats && data.stats.length > 0 && (
            <dl className="mt-3 grid grid-flow-col gap-2 border-t border-border pt-3 text-center">
              {data.stats.map((s) => (
                <div key={s.label}><dd className="font-bold tabular-nums">{s.value}</dd><dt className="text-[11px] text-muted-foreground">{s.label}</dt></div>
              ))}
            </dl>
          )}

          {(data.leadId || data.canOpenProfile !== false || data.canCreateEnquiry || data.added) && <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-border pt-3">
            {data.leadId && <Link href={`/leads/${data.leadId}`} onClick={() => setOpen(false)} className="inline-flex h-8 items-center whitespace-nowrap rounded-full bg-brand px-3 text-xs font-semibold text-brand-foreground hover:opacity-90">Open lead</Link>}
            {data.canOpenProfile !== false && <Link href={`/learners/${data.id}`} onClick={() => setOpen(false)} className={data.leadId ? "inline-flex h-8 items-center whitespace-nowrap rounded-full border border-foreground px-3 text-xs font-semibold hover:bg-brand-tint" : "inline-flex h-8 items-center whitespace-nowrap rounded-full bg-brand px-3 text-xs font-semibold text-brand-foreground hover:opacity-90"}>Open profile</Link>}
            {data.canCreateEnquiry && <Link href={`/leads/new?learner=${data.id}`} onClick={() => setOpen(false)} className="inline-flex h-8 items-center whitespace-nowrap rounded-full border border-foreground px-3 text-xs font-semibold hover:bg-brand-tint">Create lead</Link>}
            {data.added && <span className="w-full text-[11px] text-muted-foreground">Added {data.added}</span>}
          </div>}
        </div>,
        document.body,
      )}
    </span>
  );
}
