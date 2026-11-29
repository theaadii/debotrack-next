"use client";

import Form from "next/form";

/**
 * A search/filter form that navigates client-side (no full page reload) and applies itself when a dropdown or date
 * changes (typing in search still needs Enter). Scroll position is kept.
 */
export function AutoSubmitForm({ action, children, ...props }: { action: string } & Omit<React.ComponentProps<typeof Form>, "action">) {
  return (
    <Form
      action={action}
      scroll={false}
      {...props}
      onChange={(e) => {
        const t = e.target;
        if (t instanceof HTMLSelectElement || (t instanceof HTMLInputElement && t.type === "date")) e.currentTarget.requestSubmit();
      }}
    >
      {children}
    </Form>
  );
}
