import { MatchHint } from "@/components/learners/match-hint";
import { AreaField, FormGrid, SelectField, TextField } from "@/components/forms";
import { KindPlace, type KindPlaceValues } from "@/components/learners/kind-place";
import { canPick } from "@/lib/owner";

export type LearnerDefaults = KindPlaceValues & Partial<{ name: string; phone: string; email: string; city: string; owner_id: string }>;

/** Phone and email: either is enough, so both carry the star and say so. */
export const CONTACT_HINT = "Phone or email: at least one is needed.";

/** The learner's details, shared by "add learner" and "edit learner". */
export function LearnerFields({
  d = {},
  colleges,
  degrees,
  branches,
  counsellors,
  meId,
  currentOwner,
  ownerBarred,
  editingId,
}: {
  d?: LearnerDefaults;
  colleges: { id: number; name: string }[];
  degrees: string[];
  branches: string[];
  /** Given only to people who may assign learners; listed by name, with `meId` preselected for a new learner. */
  counsellors?: { id: number; name: string }[];
  meId?: number;
  /** The saved owner, kept as a choice even when no longer active. */
  currentOwner?: { id: number; name: string } | null;
  /** The saved owner is not an Administrator or Counsellor (Super Admin or custom role): someone else must be chosen. */
  ownerBarred?: boolean;
  editingId?: number;
}) {
  // A new learner goes to the person adding them, unless that is the Super Admin (not in the list): then unassigned.
  const meOk = canPick(counsellors, meId);
  return (
    <FormGrid>
      <TextField name="name" label="Name" required defaultValue={d.name} className="md:col-span-2" />
      <TextField name="phone" label="Phone" type="tel" inputMode="tel" defaultValue={d.phone} hint={`${CONTACT_HINT} Several numbers: separate with commas.`} required />
      <TextField name="email" label="Email" type="email" defaultValue={d.email} hint={CONTACT_HINT} required />
      <MatchHint mode="learner" except={editingId} />
      <KindPlace d={d} colleges={colleges} degrees={degrees} branches={branches} />
      <TextField name="city" label="City" defaultValue={d.city} />
      {counsellors && (
        <SelectField name="owner_id" label="Counsellor" defaultValue={d.owner_id || (!editingId && meOk ? meId : "")} emptyLabel={ownerBarred ? "Choose counsellor" : editingId || !meOk ? "Unassigned" : null} options={[
            ...counsellors.map((u) => ({ value: u.id, label: u.name })),
            ...(currentOwner && !counsellors.some((u) => u.id === currentOwner.id) ? [{ value: currentOwner.id, label: `${currentOwner.name} (disabled)` }] : []),
          ]} />
      )}
    </FormGrid>
  );
}

export { AreaField };
