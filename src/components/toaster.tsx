"use client";

import { useTheme } from "next-themes";
import { Toaster as Sonner } from "sonner";

/** Sonner defaults to its light theme; follow the app's resolved light/dark theme instead. */
export function Toaster() {
  const { resolvedTheme } = useTheme();
  return <Sonner theme={resolvedTheme === "dark" ? "dark" : "light"} richColors closeButton position="top-right" />;
}
