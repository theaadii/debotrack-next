"use client";

import { Button } from "@/components/ui/button";
import { confirmDialog } from "@/components/ui/confirm";

/** A submit button inside a server-action form that asks "Are you sure?" in the app's own dialog first. */
export function ConfirmButton({
  message,
  confirmLabel = "Delete",
  danger = true,
  children,
  ...props
}: { message: string; confirmLabel?: string; danger?: boolean } & React.ComponentProps<typeof Button>) {
  return (
    <Button
      type="submit"
      onClick={async (e) => {
        e.preventDefault();
        const button = e.currentTarget;
        if (await confirmDialog({ title: message, confirmLabel, danger })) button.form?.requestSubmit(button);
      }}
      {...props}
    >
      {children}
    </Button>
  );
}
