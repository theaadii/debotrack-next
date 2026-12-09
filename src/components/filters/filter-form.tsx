"use client";

import Form from "next/form";
import { Select } from "@/components/ui/field";

/** The sort dropdown beside the Filters button: choosing an order applies it right away (with the other filters as they stand). */
export function SortSelect(props: React.ComponentProps<typeof Select>) {
  return <Select {...props} onChange={(e) => e.currentTarget.form?.requestSubmit()} />;
}

/**
 * The search/filter form. It navigates client-side (no full page reload) and keeps the scroll position.
 * Filters apply when the user presses "Show results" (or Enter in search); the Filters panel then closes so the results show.
 */
export function FilterForm({ action, children, onSubmit, ...props }: { action: string } & Omit<React.ComponentProps<typeof Form>, "action">) {
  return (
    <Form
      noValidate
      action={action}
      scroll={false}
      {...props}
      onSubmit={(e) => {
        onSubmit?.(e);
        const toggle = e.currentTarget.querySelector<HTMLInputElement>("#filters-open");
        if (toggle) toggle.checked = false;
      }}
    >
      {children}
    </Form>
  );
}
