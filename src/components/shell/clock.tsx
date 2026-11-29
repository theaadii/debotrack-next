"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { formatDate } from "@/lib/utils";

function subscribeToMinutes(onChange: () => void) {
  const id = setInterval(onChange, 60_000);
  return () => clearInterval(id);
}

/** Date and time on the footer bar, from the viewer's own device. Updates at the start of each minute. */
export function Clock() {
  const [now, setNow] = useState<Date | null>(null);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const tick = () => {
      const n = new Date();
      setNow(n);
      timer = setTimeout(tick, 60_000 - (n.getSeconds() * 1000 + n.getMilliseconds()) + 50);
    };
    tick();
    return () => clearTimeout(timer);
  }, []);

  // Same width before and after the time appears, so the greeting in the middle doesn't jump.
  if (!now) return <span className="w-24 shrink-0 md:w-48" aria-hidden />;
  return (
    <time dateTime={now.toISOString()} className="flex w-24 shrink-0 items-center justify-end gap-2.5 whitespace-nowrap text-[13px] font-semibold tabular-nums md:w-48">
      <span className="hidden font-medium text-muted-foreground md:inline">
        {now.toLocaleDateString("en-GB", { weekday: "short" })}, {formatDate(now)}
      </span>
      <span>{now.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}</span>
    </time>
  );
}

/** "Good morning — <message>", with the greeting based on the viewer's own time of day. */
export function Greeting({ message }: { message: string }) {
  // The hour comes from the viewer's own device; the server renders a neutral "Hello" first.
  const hour = useSyncExternalStore(subscribeToMinutes, () => new Date().getHours(), () => -1);
  const hello = hour < 0 ? "Hello" : hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening";
  return (
    <p className="min-w-0 truncate px-2 text-center text-[13px]">
      <strong>{hello}</strong>, {message}
    </p>
  );
}
