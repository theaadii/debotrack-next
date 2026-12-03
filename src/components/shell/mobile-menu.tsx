"use client";

import { Menu, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";

/** Phone / tablet navigation drawer. The links themselves are passed in from the server. */
export function MobileMenu({ children }: { children: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  // Closing hands keyboard focus back to the menu button, so keyboard and screen-reader users aren't lost.
  const close = () => {
    setOpen(false);
    trigger.current?.focus();
  };

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      setOpen(false);
      trigger.current?.focus();
    };
    const onBack = () => setOpen(false);
    document.addEventListener("keydown", onKey);
    window.addEventListener("popstate", onBack);
    return () => {
      document.removeEventListener("keydown", onKey);
      window.removeEventListener("popstate", onBack);
    };
  }, [open]);

  return (
    <div className="lg:hidden">
      <button
        ref={trigger}
        type="button"
        onClick={() => setOpen(true)}
        aria-expanded={open}
        className="inline-flex h-9 w-9 items-center justify-center rounded-full hover:bg-muted"
        aria-label="Open menu"
      >
        <Menu size={20} />
      </button>
      {open && (
        <div className="fixed inset-0 z-50" role="dialog" aria-modal="true" aria-label="Menu">
          <button type="button" tabIndex={-1} className="absolute inset-0 bg-black/50" onClick={close} aria-label="Close menu" />
          <div className="absolute inset-y-0 left-0 flex w-64 flex-col overflow-y-auto bg-card p-3 shadow-xl" onClick={(e) => (e.target as HTMLElement).closest("a") && setOpen(false)}>
            <button type="button" autoFocus onClick={close} className="mb-2 ml-auto inline-flex h-9 w-9 items-center justify-center rounded-full hover:bg-muted" aria-label="Close menu">
              <X size={18} />
            </button>
            {children}
          </div>
        </div>
      )}
    </div>
  );
}
