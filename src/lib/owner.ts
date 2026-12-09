/** Whether the signed-in person can be picked as a counsellor (only Administrators and Counsellors are in the list): a new record then starts with them, else unassigned. */
export const canPick = (counsellors: { id: number }[] | undefined, meId: number | undefined) => !!counsellors?.some((u) => u.id === meId);
