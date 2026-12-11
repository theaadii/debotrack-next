import type { Metadata } from "next";
import { Suspense } from "react";
import { redirect } from "next/navigation";
import { getPendingSession } from "@/lib/auth";
import { AuthCard } from "../auth-card";
import { ChangeForm } from "./change-form";

export const metadata: Metadata = { title: "Choose your password" };

export default function ChangePasswordPage() {
  return (
    <AuthCard title="Choose your password" subtitle="The one you were sent is temporary. Pick your own to continue; you will use it from now on.">
      {/* The session is read per request, so the build can only prerender what is outside this. */}
      <Suspense>
        <Gate />
      </Suspense>
    </AuthCard>
  );
}

/** The form, for someone signed in who still has to choose; anyone else is sent on. */
async function Gate() {
  const session = await getPendingSession();
  if (!session) redirect("/login");
  if (!session.user.mustChangePassword) redirect("/dashboard");
  return <ChangeForm />;
}
