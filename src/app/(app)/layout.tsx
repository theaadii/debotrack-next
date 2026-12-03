import { Suspense } from "react";
import { RememberList } from "@/components/list/remember-list";
import { Shell } from "./shell";

export default function AppLayout({ children }: { children: React.ReactNode }) {
  return (
    <Shell>
      <Suspense>
        <RememberList />
      </Suspense>
      {children}
    </Shell>
  );
}
