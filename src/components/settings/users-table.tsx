"use client";

import Link from "next/link";
import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Mail, Pencil, Plus, Trash2, X } from "lucide-react";
import { toast } from "sonner";
import { Button, ButtonLink } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { RoleBadge } from "@/components/role-badge";
import { PageHeader, Table, Td, Th } from "@/components/ui/page";
import { confirmDialog } from "@/components/ui/confirm";
import { safely } from "@/lib/form-action";
import type { BulkResult, SendResult } from "@/lib/list-params";
import { cn, formatDateTime } from "@/lib/utils";

type Row = { id: number; name: string; email: string; role: string; roleLevel: number; active: boolean; lastLoginAt: Date | null };
type Mode = "email" | "delete";

/** On / off switch for "can sign in". */
function SignInSwitch({ row, meId, above, onChange }: { row: Row; meId: number; above: boolean; onChange: (id: number, active: boolean) => Promise<BulkResult> }) {
  const [on, setOn] = useState(row.active);
  const [pending, start] = useTransition();
  const self = row.id === meId && on;
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={`${row.name} can sign in`}
      disabled={pending || self || above}
      title={above ? "This person ranks above you, so only they or someone above can change them" : self ? "You can't turn off your own sign-in" : on ? "Can sign in. Click to turn off" : "Can't sign in. Click to turn on"}
      onClick={() => {
        const next = !on;
        setOn(next);
        start(async () => {
          const res = await safely(() => onChange(row.id, next));
          if (!res.ok) {
            setOn(!next);
            toast.error(res.error ?? "Could not change it.");
          } else toast.success(`${row.name} ${next ? "can sign in" : "can no longer sign in"}.`);
        });
      }}
      className="inline-flex items-center gap-2 disabled:cursor-not-allowed disabled:opacity-60"
    >
      <span className={cn("relative inline-block h-5 w-9 shrink-0 rounded-full transition-colors", on ? "bg-brand" : "bg-muted ring-1 ring-border")}>
        <span className={cn("absolute left-0 top-0.5 block h-4 w-4 rounded-full bg-white shadow transition-transform", on ? "translate-x-[18px]" : "translate-x-0.5")} />
      </span>
      <span className="w-6 text-left text-xs font-semibold">{on ? "On" : "Off"}</span>
    </button>
  );
}

/**
 * The Users list. Each row: sign-in switch and Edit. The Email and Delete buttons by "Add user" start a select mode:
 * tick users, then send their login details or delete them. While selecting, the other mode is off and leaving the page
 * is blocked until it's done (at least one email sent / the delete) or cancelled.
 */
export function UsersTable({
  rows,
  meId,
  meLevel,
  emailReady,
  setActive,
  bulkDelete,
  bulkEmail,
}: {
  rows: Row[];
  meId: number;
  /** Your role's level: people at a smaller number rank above you and can't be changed. */
  meLevel: number;
  emailReady: boolean;
  setActive: (id: number, active: boolean) => Promise<BulkResult>;
  bulkDelete: (ids: number[]) => Promise<BulkResult>;
  bulkEmail: (ids: number[]) => Promise<SendResult>;
}) {
  const [mode, setMode] = useState<Mode | null>(null);
  const [picked, setPicked] = useState<Set<number>>(new Set());
  const [pending, start] = useTransition();
  const router = useRouter();

  const stop = () => {
    setMode(null);
    setPicked(new Set());
  };

  // While selecting: no leaving the page (links, back to Settings, closing the tab) until finished or cancelled.
  useEffect(() => {
    if (!mode) return;
    const onClick = (e: MouseEvent) => {
      const a = (e.target as Element | null)?.closest?.("a[href]");
      if (!a) return;
      e.preventDefault();
      e.stopPropagation();
      toast.info(`Finish ${mode === "email" ? "sending" : "deleting"}, or press Cancel, before leaving this page.`, { id: "users-lock" });
    };
    const onLeave = (e: BeforeUnloadEvent) => e.preventDefault();
    document.addEventListener("click", onClick, true);
    window.addEventListener("beforeunload", onLeave);
    return () => {
      document.removeEventListener("click", onClick, true);
      window.removeEventListener("beforeunload", onLeave);
    };
  }, [mode]);

  const toggle = (id: number) =>
    setPicked((p) => {
      const n = new Set(p);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  // Who can be picked: never yourself or anyone ranking above you; for email, only users who can sign in.
  const pickable = rows.filter((r) => r.id !== meId && r.roleLevel >= meLevel && (mode === "delete" ? true : mode === "email" ? r.active : false));
  const all = pickable.length > 0 && pickable.every((r) => picked.has(r.id));
  // A row that can no longer be picked (sign-in switched off meanwhile) doesn't count.
  const ids = pickable.filter((r) => picked.has(r.id)).map((r) => r.id);
  const label = `${ids.length} user${ids.length === 1 ? "" : "s"}`;

  const run = async () => {
    if (mode === "delete") {
      if (!(await confirmDialog({ title: `Delete ${label}?`, message: "They're signed out and can never sign in again. Their leads, learners and quotes stay, unassigned.", confirmLabel: "Delete", danger: true }))) return;
      start(async () => {
        const res = await safely(() => bulkDelete(ids));
        if (!res.ok) return void toast.error(res.error ?? "Could not delete.");
        toast.success(`${res.count} user${res.count === 1 ? "" : "s"} deleted.`);
        stop();
        router.refresh();
      });
    } else if (mode === "email") {
      if (!(await confirmDialog({ title: `Email login details to ${label}?`, message: "Each gets a new password by email; their current password stops working.", confirmLabel: "Send" }))) return;
      start(async () => {
        const res = await safely(() => bulkEmail(ids));
        const left = res.remaining ?? 0;
        // Handled in pieces: the users that failed or weren't reached yet stay ticked, so one more press carries on.
        const keep = new Set([...(res.failed ?? []).map((f) => f.id), ...ids.slice(ids.length - left)]);
        const next = () => (keep.size ? setPicked(keep) : stop());
        if (!res.ok) {
          toast.error(res.error ?? "Nothing was sent.");
          if (res.done) next();
          return;
        }
        const total = ids.length;
        toast.success(left > 0 ? `Sent to ${res.count} of ${total}. ${left} remaining: send again (they're still selected).` : `Login details sent to ${res.count} user${res.count === 1 ? "" : "s"}.`);
        if (res.error) toast.warning(res.error);
        next();
        router.refresh();
      });
    }
  };

  const pill = "inline-flex h-10 w-10 items-center justify-center rounded-full border border-foreground hover:bg-brand-tint disabled:cursor-not-allowed disabled:opacity-40";
  return (
    <>
      <PageHeader
        title="Users"
        back="/settings"
        crumbs={[{ label: "Settings", href: "/settings" }, { label: "Users" }]}
        actions={
          mode ? (
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-sm font-semibold tabular-nums" aria-live="polite">{ids.length ? `${label} selected` : `Tick the users to ${mode === "email" ? "email" : "delete"}`}</span>
              <Button type="button" size="sm" variant="secondary" onClick={() => setPicked(all ? new Set() : new Set(pickable.map((r) => r.id)))}>{all ? "Deselect all" : "Select all"}</Button>
              <Button type="button" variant={mode === "delete" ? "danger" : "primary"} disabled={ids.length === 0 || pending} aria-busy={pending} onClick={run}>
                {mode === "delete" ? <><Trash2 size={15} aria-hidden /> {pending ? "Deleting…" : "Delete"}</> : <><Mail size={15} aria-hidden /> {pending ? "Sending…" : "Send login details"}</>}
              </Button>
              <Button type="button" variant="secondary" onClick={stop} disabled={pending}><X size={15} aria-hidden /> Cancel</Button>
            </div>
          ) : (
            <div className="flex items-center gap-2">
              <button type="button" className={pill} onClick={() => setMode("email")} disabled={!emailReady} aria-label="Email login details to users" title={emailReady ? "Email login details" : "Email sending isn't set up yet"}>
                <Mail size={16} />
              </button>
              <button type="button" className={pill} onClick={() => setMode("delete")} aria-label="Delete users" title="Delete users">
                <Trash2 size={16} />
              </button>
              <ButtonLink href="/settings/users/new"><Plus size={16} aria-hidden /> Add user</ButtonLink>
            </div>
          )
        }
      />
      <Card className="p-0">
        <div className="px-1 md:px-2">
          <Table>
            <thead>
              <tr>
                <Th className="w-12">{mode ? <span className="sr-only">Select</span> : "Sr"}</Th>
                <Th>Name</Th><Th>Email</Th><Th>Role</Th><Th>Can sign in</Th><Th>Last sign-in</Th><Th className="w-12"><span className="sr-only">Edit</span></Th>
              </tr>
            </thead>
            <tbody>
              {rows.map((u, i) => {
                const canPick = pickable.some((r) => r.id === u.id);
                return (
                  <tr key={u.id} className={cn(picked.has(u.id) && "bg-brand-tint/40")}>
                    <Td className="tabular-nums text-muted-foreground">
                      {mode ? (
                        <input
                          type="checkbox"
                          checked={canPick && picked.has(u.id)}
                          disabled={!canPick}
                          onChange={() => toggle(u.id)}
                          aria-label={`Select ${u.name}`}
                          title={canPick ? undefined : u.roleLevel < meLevel ? "Ranks above you" : u.id !== meId ? "Their sign-in is off" : mode === "delete" ? "You can't delete your own account" : "Change your own password under Account"}
                          className="h-4 w-4 cursor-pointer accent-[var(--brand)] disabled:cursor-not-allowed"
                        />
                      ) : i + 1}
                    </Td>
                    <Td>{mode || u.roleLevel < meLevel ? <span className="font-semibold">{u.name}</span> : <Link href={`/settings/users/${u.id}/edit`} className="font-semibold text-brand hover:underline">{u.name}</Link>}</Td>
                    <Td>{u.email}</Td>
                    <Td><RoleBadge name={u.role} level={u.roleLevel} /></Td>
                    <Td><SignInSwitch key={`${u.id}:${u.active}`} row={u} meId={meId} above={u.roleLevel < meLevel} onChange={setActive} /></Td>
                    <Td>{formatDateTime(u.lastLoginAt)}</Td>
                    <Td className="text-right">
                      {!mode && u.roleLevel >= meLevel && <ButtonLink href={`/settings/users/${u.id}/edit`} variant="ghost" size="icon" aria-label={`Edit ${u.name}`}><Pencil size={16} /></ButtonLink>}
                    </Td>
                  </tr>
                );
              })}
            </tbody>
          </Table>
        </div>
      </Card>
    </>
  );
}
