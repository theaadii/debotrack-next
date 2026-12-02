"use client";

import { useEffect } from "react";

const EVERY_MS = 60_000;
const EVENTS = ["pointerdown", "keydown", "wheel"] as const;

/**
 * Tells the server the person is here (at most once a minute), which restarts the idle timeout. This covers long
 * stretches in one form, where nothing else reaches the server. A 401 means it already ran out: go to sign-in.
 */
export function SessionKeepAlive() {
  useEffect(() => {
    let last = 0;
    const touch = async () => {
      if (Date.now() - last < EVERY_MS) return;
      last = Date.now();
      try {
        const res = await fetch("/api/session", { method: "POST", cache: "no-store" });
        // A full load on purpose: it throws away the signed-in pages the router has cached.
        // eslint-disable-next-line @next/next/no-location-assign-relative-destination
        if (res.status === 401) window.location.assign("/login");
      } catch {
        last = 0; // offline: try again on the next click or key
      }
    };
    void touch(); // opening the page counts as use
    EVENTS.forEach((e) => window.addEventListener(e, touch, { capture: true, passive: true }));
    return () => EVENTS.forEach((e) => window.removeEventListener(e, touch, { capture: true }));
  }, []);
  return null;
}
