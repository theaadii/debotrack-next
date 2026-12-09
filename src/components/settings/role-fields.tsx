"use client";

import { useState } from "react";
import { FormGrid, SelectField, TextField, AreaField } from "@/components/forms";
import { ADMIN_LEVEL, COUNSELLOR_LEVEL, MAX_LEVEL, PERMISSION_GROUPS, SUPER_LEVEL } from "@/lib/permissions";

export function RoleFields({ d }: { d?: { name?: string; description?: string | null; permissionType?: string; viewScope?: string; permissions?: string[]; level?: number } }) {
  const isSuper = d?.level === SUPER_LEVEL;
  const [type, setType] = useState(d?.permissionType ?? "custom");
  const [chosen, setChosen] = useState(() => new Set(d?.permissions ?? []));
  const full = type === "all";
  // Delete notes and follow-ups is never part of Full access: the Super Admin has it, and ticks it for anyone else.
  const OWN = "activities.delete";
  const toggle = (keys: string[], on: boolean) =>
    setChosen((prev) => {
      const next = new Set(prev);
      for (const k of keys) {
        if (on) next.add(k);
        else next.delete(k);
      }
      return next;
    });
  const all = PERMISSION_GROUPS.flatMap((g) => g.items.map((i) => i.key));
  const counsellorKeys = ["leads.view", "leads.create", "leads.edit", "leads.import", "leads.export", "learners.view", "learners.manage", "programs.view", "connections.view", "activities.manage", "quotes.view", "quotes.create", "quotes.edit"];
  return (
    <div className="space-y-5">
      {isSuper && (
        <p role="note" className="rounded-xl border border-border bg-muted/60 px-4 py-3 text-sm">
          <b>This role is locked.</b> The Super Admin is level 1 with full access to everyone&apos;s data, and can&apos;t be deleted. Only the name and description can change.
        </p>
      )}
      <FormGrid>
        <TextField name="name" label="Role name" required defaultValue={d?.name} />
        <TextField name="level" label="Level" type="number" min={SUPER_LEVEL + 1} max={MAX_LEVEL} required={!isSuper} disabled={isSuper} defaultValue={isSuper ? SUPER_LEVEL : (d?.level ?? COUNSELLOR_LEVEL)} hint={isSuper ? `The Super Admin is level ${SUPER_LEVEL} and can't change.` : `Lower numbers rank higher (Administrator ${ADMIN_LEVEL}, Counsellor ${COUNSELLOR_LEVEL}). A person manages only people at their own level or below.`} />
        <SelectField name="view_scope" label="Which leads and learners can they see?" emptyLabel={null} disabled={isSuper} defaultValue={d?.viewScope ?? "all"} hint="“Only their own” shows just the leads, learners and quotes assigned to them, and their Dashboard counts only those." options={[{ value: "all", label: "Everyone's" }, { value: "own", label: "Only their own" }]} />
        <AreaField name="description" label="Description" defaultValue={d?.description} className="md:col-span-2" />
        <SelectField name="permission_type" label="Access" emptyLabel={null} disabled={isSuper} defaultValue={type} onChange={(e) => setType(e.target.value)} className="md:col-span-2" hint="“Full access” ignores the checkboxes below, except Delete notes and follow-ups: it is for administrators." options={[{ value: "custom", label: "Only what is ticked below" }, { value: "all", label: "Full access (administrator)" }]} />
      </FormGrid>
      <fieldset className="space-y-4">
        <legend className="mb-1 text-sm font-bold">Permissions</legend>
        <p className="text-xs text-muted-foreground">Managing users is only for Full-access roles, and Roles &amp; permissions only for the Super Admin, so neither is listed here.</p>
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <button type="button" disabled={full} onClick={() => setChosen(new Set(counsellorKeys))} className="rounded-full border border-border px-3 py-1 font-semibold hover:bg-muted disabled:opacity-50">Counsellor preset</button>
          <button type="button" disabled={full} onClick={() => setChosen(new Set(all))} className="rounded-full border border-border px-3 py-1 font-semibold hover:bg-muted disabled:opacity-50">Tick all</button>
          <button type="button" disabled={full} onClick={() => setChosen(new Set())} className="rounded-full border border-border px-3 py-1 font-semibold hover:bg-muted disabled:opacity-50">Clear</button>
          <span className="text-muted-foreground" aria-live="polite">{full ? "Full access: every permission is on, except Delete notes and follow-ups." : `${chosen.size} of ${all.length} ticked`}</span>
        </div>
        {PERMISSION_GROUPS.map((g) => (
          <div key={g.group}>
            <div className="mb-1.5 flex items-center gap-3">
              <p className="text-sm font-semibold text-muted-foreground">{g.group}</p>
              <button type="button" disabled={full} className="text-xs text-brand underline disabled:opacity-50" onClick={() => toggle(g.items.map((i) => i.key), !g.items.every((i) => chosen.has(i.key)))}>
                {g.items.every((i) => chosen.has(i.key)) ? "Clear group" : "Tick group"}
              </button>
            </div>
            <div className="grid gap-1.5 sm:grid-cols-2">
              {g.items.map((i) => (
                <label key={i.key} className="flex items-start gap-2 text-sm">
                  <input type="checkbox" name="permissions" value={i.key} checked={isSuper && i.key === OWN ? true : (full && i.key !== OWN) || chosen.has(i.key)} disabled={(full && i.key !== OWN) || (isSuper && i.key === OWN)} onChange={(e) => toggle([i.key], e.target.checked)} className="mt-0.5 h-4 w-4 accent-[var(--brand)]" />
                  {i.label}
                </label>
              ))}
            </div>
          </div>
        ))}
      </fieldset>
    </div>
  );
}
