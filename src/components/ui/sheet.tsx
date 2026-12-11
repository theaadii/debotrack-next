"use client";

import { createContext, useContext, useEffect, useId, useRef } from "react";
import { usePathname, useRouter } from "next/navigation";
import { X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export const CloseCtx = createContext<(() => void) | null>(null);
/** Inside a Sheet: closes it (null elsewhere, e.g. on a full page). */
export const useCloseSheet = () => useContext(CloseCtx);

/**
 * A button that opens a popup card over the page, closed with ✕, Esc or a click outside.
 * "bottom" slides up from the bottom edge (import); "center" pops in the middle (plan a follow-up).
 * `openParam`: open on arrival when the URL has ?<openParam>=1, and drop it from the URL on close.
 */
export function Sheet({
  label,
  labelText,
  title,
  variant = "secondary",
  size,
  triggerClassName,
  position = "bottom",
  wide = false,
  openParam,
  initialOpen = false,
  onClosed,
  children,
}: {
  label: React.ReactNode;
  /** Accessible name for the button when `label` is only an icon or a short word that needs context. */
  labelText?: string;
  title: string;
  variant?: "primary" | "secondary" | "ghost";
  /** Size and extra classes of the opening button (defaults to a normal button). */
  size?: "sm" | "md" | "icon";
  triggerClassName?: string;
  position?: "bottom" | "center";
  /** A centred popup for long text: wider than the default. */
  wide?: boolean;
  openParam?: string;
  initialOpen?: boolean;
  /** Runs whenever the popup closes (✕, Esc, outside click or a Cancel/Save inside): reset what it showed. */
  onClosed?: () => void;
  children: React.ReactNode;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const downOnBackdrop = useRef(false);
  const titleId = useId();
  const router = useRouter();
  const pathname = usePathname();

  // The cleanup also runs when the page is left (it stays mounted, hidden): a modal must not stay open behind it.
  useEffect(() => {
    const el = dialog.current;
    if (initialOpen) el?.showModal();
    return () => el?.close();
  }, [initialOpen]);

  const close = () => dialog.current?.close();
  const onClose = () => {
    if (!dialog.current?.open) onClosed?.();
    // Open again already (the close event arrives late): leave the URL alone.
    if (!openParam || dialog.current?.open) return;
    const params = new URLSearchParams(window.location.search);
    if (!params.has(openParam)) return;
    params.delete(openParam);
    // A real navigation (not just replaceState), so the page's `initialOpen` turns false and a later ?import=1 link opens it again.
    router.replace(params.size ? `${pathname}?${params}` : pathname, { scroll: false });
  };

  return (
    <>
      <Button type="button" variant={variant} size={size} className={triggerClassName} aria-label={labelText} onClick={() => dialog.current?.showModal()}>{label}</Button>
      <dialog
        ref={dialog}
        onClose={onClose}
        onMouseDown={(e) => (downOnBackdrop.current = e.target === dialog.current)}
      onClick={(e) => e.target === dialog.current && downOnBackdrop.current && close()}
        aria-labelledby={titleId}
        className={cn(
          "thin-scroll max-w-none overflow-y-auto border border-border bg-background p-0 text-foreground shadow-2xl backdrop:bg-black/50",
          position === "bottom"
            ? "mx-auto mb-0 mt-auto max-h-[88vh] w-[min(56rem,100vw)] rounded-t-3xl open:[animation:sheet-up_0.32s_cubic-bezier(0.22,1,0.36,1)_both]"
            : cn("m-auto max-h-[90vh] rounded-2xl", wide ? "w-[min(56rem,calc(100vw-2rem))]" : "w-[min(40rem,calc(100vw-2rem))]") + " open:[animation:login-fade_0.18s_ease-out_both]",
        )}
      >
        <div className="sticky top-0 z-20 flex items-center justify-between gap-3 border-b border-border bg-background/95 px-5 py-3 backdrop-blur">
          {position === "bottom" && <span aria-hidden className="absolute left-1/2 top-1.5 h-1 w-10 -translate-x-1/2 rounded-full bg-border" />}
          <h2 id={titleId} className="text-lg font-bold">{title}</h2>
          <button type="button" onClick={close} aria-label="Close" className="rounded-full p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground">
            <X size={18} />
          </button>
        </div>
        <div className="p-4 md:p-5">
          <CloseCtx.Provider value={close}>{children}</CloseCtx.Provider>
        </div>
      </dialog>
    </>
  );
}
