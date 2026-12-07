import { Badge } from "@/components/ui/card";
import { SUPER_LEVEL } from "@/lib/permissions";

/** A role as a pill, coloured by its level so it reads the same everywhere: Super Admin solid, Administrator green, Counsellor outlined, anything below muted. */
export function RoleBadge({ name, level }: { name: string; level: number }) {
  const tone = level <= SUPER_LEVEL ? "solid" : level === 2 ? "brand" : level === 3 ? "neutral" : "muted";
  return <Badge tone={tone}>{name}</Badge>;
}
