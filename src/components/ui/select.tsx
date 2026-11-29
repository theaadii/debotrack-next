"use client";

import { Children, Fragment, isValidElement, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { Check, ChevronDown } from "lucide-react";
import { cn } from "@/lib/utils";
import { controlClass } from "./control";

type Opt = { value: string; label: string; disabled: boolean };

const text = (n: React.ReactNode): string =>
  typeof n === "string" || typeof n === "number" ? String(n) : Array.isArray(n) ? n.map(text).join("") : isValidElement<{ children?: React.ReactNode }>(n) ? text(n.props.children) : "";

/** The <option>s among the children (also inside fragments, arrays and `cond && <option>`). */
function readOptions(children: React.ReactNode): Opt[] {
  const out: Opt[] = [];
  Children.forEach(children, (c) => {
    if (!isValidElement<{ children?: React.ReactNode; value?: string | number; disabled?: boolean }>(c)) return;
    if (c.type === Fragment) out.push(...readOptions(c.props.children));
    else if (c.type === "option") out.push({ value: String(c.props.value ?? text(c.props.children)), label: text(c.props.children), disabled: !!c.props.disabled });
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
};

/**
 * The app's dropdown. Same props as <select> and used the same way (children are <option>s, `name` posts with the form,
 * `defaultValue` or `value` + `onChange`). A hidden native <select> still holds the value, so forms, form reset and
 * onChange work unchanged; what people see and use is a button and a list in the browser's top layer (above dialogs,
 * never clipped by a scrolling card).
 */
export function Select({ className, children, unstyled, id, value, defaultValue, onChange, disabled, name, required, form, ...aria }: Props) {
  const options = readOptions(children);
  const native = useRef<HTMLSelectElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLUListElement>(null);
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
    const h = Math.min(288, options.length * 36 + 8);
    const up = below < h + 8 && r.top > below;
    setPos({ left: Math.max(8, Math.min(r.left, window.innerWidth - Math.max(r.width, 176) - 8)), minWidth: Math.max(r.width, 176), maxWidth: "calc(100vw - 16px)", ...(up ? { bottom: window.innerHeight - r.top + 4 } : { top: r.bottom + 4 }) });
  };

  const show = () => {
    if (disabled) return;
    place();
    list.current?.showPopover();
  };
  const hide = () => list.current?.hidePopover();

  // While open: the chosen option is in view, and any scroll or resize outside the list closes it.
  useLayoutEffect(() => {
    if (!open) return;
    list.current?.querySelector("[aria-selected=true]")?.scrollIntoView({ block: "nearest" });
    const close = (e: Event) => !list.current?.contains(e.target as Node) && hide();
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
    for (let i = from + step; i >= 0 && i < options.length; i += step) if (!options[i]!.disabled) return i;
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
      list.current?.children[next]?.scrollIntoView({ block: "nearest" });
    } else if (k === "Enter" || k === " ") {
      e.preventDefault();
      pick(options[active]);
    } else if (k.length === 1) {
      // Type to jump, like a native select.
      const t = typed.current;
      t.text = Date.now() - t.at < 700 ? t.text + k.toLowerCase() : k.toLowerCase();
      t.at = Date.now();
      const i = options.findIndex((o) => !o.disabled && o.label.toLowerCase().startsWith(t.text));
      if (i >= 0) {
        setActive(i);
        list.current?.children[i]?.scrollIntoView({ block: "nearest" });
      }
    }
  };

  const widths = (className ?? "").split(/\s+/).filter((c) => /^(\w+:)?(w-|min-w-|max-w-|flex-|basis-)/.test(c)).join(" ");
  return (
    <div className={cn(unstyled ? "relative inline-flex min-w-0 max-w-full" : "relative", !unstyled && (widths || "w-full"))}>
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
      <button
        ref={button}
        type="button"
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
      <ul
        ref={list}
        id={listId}
        popover="auto"
        role="listbox"
        aria-label={typeof aria["aria-label"] === "string" ? aria["aria-label"] : undefined}
        aria-labelledby={aria["aria-label"] ? undefined : id ? `${id}-label` : undefined}
        onToggle={(e) => {
          // Opening (by click, key or the browser) starts on the chosen option.
          const isOpen = e.newState === "open";
          setOpen(isOpen);
          if (isOpen) {
            place();
            setActive(options.findIndex((o) => o.value === current));
          }
        }}
        style={{ position: "fixed", inset: "auto", margin: 0, ...pos }}
        className="thin-scroll max-h-72 overflow-y-auto rounded-xl border border-border bg-card p-1 text-sm text-foreground shadow-xl"
      >
        {options.map((o, i) => (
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
  );
}
