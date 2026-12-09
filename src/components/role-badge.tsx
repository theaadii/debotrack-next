import { Badge } from "@/components/ui/card";
import { ADMIN_LEVEL, COUNSELLOR_LEVEL, SUPER_LEVEL } from "@/lib/permissions";

/** A role as a pill, coloured by its level so it reads the same everywhere: Super Admin solid, Administrator green, Counsellor outlined, anything below muted. */
export function RoleBadge({ name, level }: { name: string; level: number }) {
  const tone = level <= SUPER_LEVEL ? "solid" : level === ADMIN_LEVEL ? "brand" : level === COUNSELLOR_LEVEL ? "neutral" : "muted";
  return <Badge tone={tone}>{name}</Badge>;
}
