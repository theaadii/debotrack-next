"use client";

import { Children, Fragment, isValidElement, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { Check, ChevronDown } from "lucide-react";
import { cn } from "@/lib/utils";
import { controlClass } from "./control";

/** `keys`: extra words the search box also matches (an option's `data-keywords`, e.g. a short code beside a long name). */
type Opt = { value: string; label: string; disabled: boolean; keys: string };

const text = (n: React.ReactNode): string =>
  typeof n === "string" || typeof n === "number" ? String(n) : Array.isArray(n) ? n.map(text).join("") : isValidElement<{ children?: React.ReactNode }>(n) ? text(n.props.children) : "";

/** The <option>s among the children (also inside fragments, arrays and `cond && <option>`). */
function readOptions(children: React.ReactNode): Opt[] {
  const out: Opt[] = [];
  Children.forEach(children, (c) => {
    if (!isValidElement<{ children?: React.ReactNode; value?: string | number; disabled?: boolean; "data-keywords"?: string }>(c)) return;
    if (c.type === Fragment) out.push(...readOptions(c.props.children));
    else if (c.type === "option") out.push({ value: String(c.props.value ?? text(c.props.children)), label: text(c.props.children), disabled: !!c.props.disabled, keys: c.props["data-keywords"] ?? "" });
  });
  return out;
}

/** Makes `value` the option a form reset goes back to. */
function markDefault(el: HTMLSelectElement, value: string) {
  for (const o of el.options) o.defaultSelected = o.value === value;
}

type Props = React.SelectHTMLAttributes<HTMLSelectElement> & {
  /** Only `className` styles the button (e.g. the status pill); otherwise it looks like the other form controls. */
  unstyled?: boolean;
  /** The search box at the top of the list. On by default; pass `searchable={false}` for short fixed lists. */
  searchable?: boolean;
};

// Options are read from <option> children (also inside fragments and arrays), mirroring <select>: wrap them in a component and the list is empty.
const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
const matches = (o: Opt, q: string) => !q || norm(o.label).includes(norm(q)) || norm(o.keys).includes(norm(q));

/**
 * The app's dropdown. Same props as <select> and used the same way (children are <option>s, `name` posts with the form,
 * `defaultValue` or `value` + `onChange`). A hidden native <select> still holds the value, so forms, form reset and
 * onChange work unchanged; what people see and use is a button and a list in the browser's top layer (above dialogs,
 * never clipped by a scrolling card).
 */
export function Select({ className, children, unstyled, searchable = true, id, value, defaultValue, onChange, disabled, name, required, form, ...aria }: Props) {
  const options = readOptions(children);
  const native = useRef<HTMLSelectElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const pop = useRef<HTMLDivElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState("");
  // Matching ignores case, spaces and dots ("b e" finds "B.E."); indexes stay those of `options`.
  const shown = (i: number) => matches(options[i]!, query);
  const listId = useId();
  const controlled = value !== undefined;
  const [own, setOwn] = useState(String(defaultValue ?? options[0]?.value ?? ""));
  const current = controlled ? String(value) : own;
  const selected = options.find((o) => o.value === current) ?? options[0];
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const [pos, setPos] = useState<React.CSSProperties>({});
  const typed = useRef({ text: "", at: 0 });
  const latest = useRef<string | undefined>(undefined);

  // The native select is the source of truth: follow it after a change or a form reset (React resets forms after actions).
  useEffect(() => {
    const el = native.current;
    const f = el?.form;
    if (!el) return;
    const sync = () => setOwn(el.value);
    const onReset = () =>
      setTimeout(() => {
        if (latest.current !== undefined) el.value = latest.current;
        sync();
      });
    el.addEventListener("change", sync);
    f?.addEventListener("reset", onReset);
    return () => {
      el.removeEventListener("change", sync);
      f?.removeEventListener("reset", onReset);
    };
  }, []);

  // Controlled: React resets the form after every action (even a failed save) but never marks the controlled option as
  // the default, so the reset would post the first option while the button still shows `value`. Keep the default in step.
  useLayoutEffect(() => {
    latest.current = controlled ? String(value) : undefined;
    if (controlled && native.current) markDefault(native.current, String(value));
  });

  const place = () => {
    const r = button.current!.getBoundingClientRect();
    const below = window.innerHeight - r.bottom;
    const h = Math.min(288, options.length * 36 + 8) + (searchable ? 48 : 0);
    const up = below < h + 8 && r.top > below;
    // As wide as the button at least, wider when the options need it; as tall as its options, up to a limit.
    setPos({
      left: Math.max(8, Math.min(r.left, window.innerWidth - Math.max(r.width, 176) - 8)),
      minWidth: Math.max(r.width, 176),
      maxWidth: "calc(100vw - 16px)",
      top: up ? "auto" : r.bottom + 4,
      bottom: up ? window.innerHeight - r.top + 4 : "auto",
    });
  };

  const show = () => {
    if (disabled) return;
    place();
    pop.current?.showPopover();
  };
  const hide = () => pop.current?.hidePopover();
  const reveal = (i: number) => document.getElementById(`${listId}-${i}`)?.scrollIntoView({ block: "nearest" });

  // While open: the chosen option is in view, and any scroll or resize outside the list closes it.
  useLayoutEffect(() => {
    if (!open) return;
    pop.current?.querySelector("[aria-selected=true]")?.scrollIntoView({ block: "nearest" });
    const close = (e: Event) => !pop.current?.contains(e.target as Node) && hide();
    window.addEventListener("scroll", close, true);
    window.addEventListener("resize", hide);
    return () => {
      window.removeEventListener("scroll", close, true);
      window.removeEventListener("resize", hide);
    };
  }, [open]);

  const pick = (o: Opt | undefined) => {
    if (!o || o.disabled) return;
    hide();
    button.current?.focus();
    const el = native.current!;
    if (o.value === el.value) return;
    // Set the native value and fire a real change event: React's onChange runs exactly as for a plain <select>.
    Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")!.set!.call(el, o.value);
    el.dispatchEvent(new Event("change", { bubbles: true }));
  };

  const move = (from: number, step: number) => {
    for (let i = from + step; i >= 0 && i < options.length; i += step) if (!options[i]!.disabled && shown(i)) return i;
    return from;
  };

  const onKey = (e: React.KeyboardEvent) => {
    const k = e.key;
    if (!open) {
      if (k === "ArrowDown" || k === "ArrowUp" || k === "Enter" || k === " ") {
        e.preventDefault();
        show();
      }
      return;
    }
    if (k === "Escape" || k === "Tab") return hide();
    if (k === "ArrowDown" || k === "ArrowUp" || k === "Home" || k === "End") {
      e.preventDefault();
      const next = k === "Home" ? move(-1, 1) : k === "End" ? move(options.length, -1) : move(active, k === "ArrowDown" ? 1 : -1);
      setActive(next);
      reveal(next);
    } else if (k === "Enter" || (k === " " && !searchable)) {
      e.preventDefault();
      pick(active >= 0 && shown(active) ? options[active] : undefined);
    } else if (k.length === 1 && !searchable) {
      // Type to jump, like a native select.
      const t = typed.current;
      t.text = Date.now() - t.at < 700 ? t.text + k.toLowerCase() : k.toLowerCase();
      t.at = Date.now();
      const i = options.findIndex((o) => !o.disabled && o.label.toLowerCase().startsWith(t.text));
      if (i >= 0) {
        setActive(i);
        reveal(i);
      }
    }
  };

  const widths = (className ?? "").split(/\s+/).filter((c) => /^(\w+:)?(w-|min-w-|max-w-|flex-|basis-)/.test(c)).join(" ");
  return (
    <div className={cn(unstyled ? "relative inline-flex min-w-0 max-w-full" : "relative", !unstyled && (widths || "w-full"))}>
      <button
        ref={button}
        type="button"
        role="combobox"
        id={id}
        disabled={disabled}
        popoverTarget={listId}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={listId}
        aria-activedescendant={open && active >= 0 ? `${listId}-${active}` : undefined}
        onClick={() => place()}
        onKeyDown={onKey}
        {...(aria as React.ButtonHTMLAttributes<HTMLButtonElement>)}
        className={unstyled ? cn("inline-flex items-center gap-1", className) : cn(controlClass, "flex items-center justify-between gap-2 pr-2.5 text-left", className)}
      >
        <span className="truncate">{selected?.label ?? ""}</span>
        <ChevronDown size={unstyled ? 13 : 16} aria-hidden className={cn("shrink-0 opacity-70 transition-transform", open && "rotate-180")} />
      </button>
      {/* After the button, so a wrapping <label> (the filter panel) labels the button, not this hidden select. */}
      <select
        ref={native}
        name={name}
        form={form}
        required={required}
        disabled={disabled}
        {...(controlled ? { value } : { defaultValue })}
        onChange={onChange}
        tabIndex={-1}
        aria-hidden
        className="pointer-events-none absolute inset-0 h-full w-full opacity-0"
      >
        {children}
      </select>
      <div
        ref={pop}
        id={listId}
        popover="auto"
        // Inside a wrapping <label> (the filter panel) a click on an option would bubble to it, which re-clicks the trigger
        // and reopens the list right after pick() closed it. Cancelling the click's default stops that label activation.
        // Keep in sync: label-click workaround, also in date-input.tsx and date-range-input.tsx.
        onClick={(e) => e.preventDefault()}
        onToggle={(e) => {
          // Opening (by click, key or the browser) starts on the chosen option, with an empty search box in focus.
          const isOpen = e.newState === "open";
          setOpen(isOpen);
          if (isOpen) {
            place();
            setQuery("");
            setActive(options.findIndex((o) => o.value === current));
            search.current?.focus();
          }
        }}
        style={{ position: "fixed", right: "auto", margin: 0, ...pos }}
        className="max-h-80 flex-col rounded-xl open:flex border border-border bg-card p-1 text-sm text-foreground shadow-xl"
      >
        {searchable && (
          <input
            ref={search}
            type="search"
            value={query}
            placeholder="Search…"
            aria-label="Search the list"
            aria-controls={`${listId}-list`}
            aria-activedescendant={active >= 0 && shown(active) ? `${listId}-${active}` : undefined}
            onChange={(e) => {
              const q = e.target.value;
              setQuery(q);
              const first = options.findIndex((o) => !o.disabled && matches(o, q));
              setActive(first);
              if (first >= 0) reveal(first);
            }}
            onKeyDown={onKey}
            className="mb-1 h-9 w-full shrink-0 rounded-lg border border-border bg-background px-2.5 text-sm outline-none focus:border-brand"
          />
        )}
        <ul
          id={`${listId}-list`}
          role="listbox"
          aria-label={typeof aria["aria-label"] === "string" ? aria["aria-label"] : undefined}
          aria-labelledby={aria["aria-label"] ? undefined : id ? `${id}-label` : undefined}
          className="thin-scroll min-h-0 overflow-y-auto"
        >
        {options.every((_, i) => !shown(i)) && <li className="px-2.5 py-2 text-muted-foreground">No matches</li>}
        {options.map((o, i) => !shown(i) ? null : (
          <li
            key={`${o.value}-${i}`}
            id={`${listId}-${i}`}
            role="option"
            aria-selected={o.value === current}
            aria-disabled={o.disabled || undefined}
            onMouseDown={(e) => e.preventDefault()}
            onMouseEnter={() => setActive(i)}
            onClick={() => pick(o)}
            className={cn(
              "flex cursor-pointer items-center justify-between gap-3 rounded-lg px-2.5 py-2",
              i === active && "bg-muted",
              o.value === current && "font-semibold text-brand",
              o.disabled && "cursor-not-allowed opacity-50",
            )}
          >
            <span className="truncate">{o.label}</span>
            {o.value === current && <Check size={14} aria-hidden className="shrink-0" />}
          </li>
        ))}
        </ul>
      </div>
    </div>
  );
}
