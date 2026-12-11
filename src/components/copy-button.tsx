"use client";

import { useRef, useState } from "react";
import { Check, Copy } from "lucide-react";
import { toast } from "sonner";

/** A small icon button that copies `value` (a phone number, an email) to the clipboard. */
export function CopyButton({ value, what }: { value: string; what: string }) {
  const [copied, setCopied] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(value);
    } catch {
      return void toast.error("Could not copy. Select the text and copy it by hand.");
    }
    toast.success(`${what} copied`);
    setCopied(true);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setCopied(false), 1500);
  };
  return (
    <button
      type="button"
      onClick={copy}
      aria-label={`Copy ${what}: ${value}`}
      title={`Copy ${what}`}
      className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-brand"
    >
      {copied ? <Check size={14} aria-hidden className="text-brand" /> : <Copy size={14} aria-hidden />}
    </button>
  );
}
