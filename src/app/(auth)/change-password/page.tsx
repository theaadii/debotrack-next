import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getPendingSession } from "@/lib/auth";
import { AuthCard } from "../auth-card";
import { ChangeForm } from "./change-form";

export const metadata: Metadata = { title: "Choose your password" };

export default async function ChangePasswordPage() {
  const session = await getPendingSession();
  if (!session) redirect("/login");
  if (!session.user.mustChangePassword) redirect("/dashboard");
  return (
    <AuthCard title="Choose your password" subtitle="The one you were sent is temporary. Pick your own to continue; you will use it from now on.">
      <ChangeForm />
    </AuthCard>
  );
}
