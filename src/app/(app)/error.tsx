"use client";

import { useEffect } from "react";
import { Button, ButtonLink } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState, PageHeader } from "@/components/ui/page";

/** Something failed on the server (e.g. the database didn't answer): keep the app around it and offer a retry. */
export default function AppError({ error, retry }: { error: unknown; retry: () => void }) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <>
      <PageHeader title="Something went wrong" crumbs={[{ label: "Dashboard", href: "/dashboard" }, { label: "Error" }]} />
      <Card>
        <EmptyState
          title="This page couldn't be loaded"
          hint="It may be a short hiccup with the server or the database. Try again; if it keeps happening, tell an administrator."
          action={
            <div className="flex gap-2">
              <Button onClick={() => retry()}>Try again</Button>
              <ButtonLink href="/dashboard" variant="secondary">Dashboard</ButtonLink>
            </div>
          }
        />
      </Card>
    </>
  );
}
