import { confirmDialog, promptDialog } from "@/components/ui/confirm";

type Stage = { id: number; name: string; kind: "open" | "won" | "lost" };

/**
 * Closing a lead should be deliberate: Won asks for a confirmation, Lost asks for a reason.
 * Resolves to what to save, or null when the person backs out.
 */
export async function confirmStage(stage: Stage): Promise<{ reason?: string } | null> {
  if (stage.kind === "won") return (await confirmDialog({ title: `Mark this lead as “${stage.name}”?`, confirmLabel: `Mark ${stage.name}` })) ? {} : null;
  if (stage.kind === "lost") {
    const reason = await promptDialog({ title: `Mark this lead as “${stage.name}”?`, input: { label: "Why?", maxLength: 500 }, confirmLabel: `Mark ${stage.name}`, danger: true });
    return reason ? { reason } : null;
  }
  return {};
}
