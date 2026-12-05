import type { Metadata } from "next";
import Link from "next/link";
import { Lock } from "lucide-react";
import { ResetPasswordForm } from "@/components/auth/reset-password-form";
import { createServerSupabaseClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Reset password", referrer: "no-referrer" };

export default async function ResetPasswordPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>;
}) {
  const { error } = await searchParams;
  const supabase = error ? null : await createServerSupabaseClient("password-recovery");
  const auth = await supabase?.auth.getUser();
  const user = auth?.data.user;

  return (
    <div className="w-full max-w-[420px] rounded-2xl border border-line bg-surface p-6 text-content shadow-xl shadow-navy/20 sm:p-8">
      <div className="mb-6 text-center">
        <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-xl bg-navy text-white">
          <Lock className="h-4.5 w-4.5" aria-hidden />
        </div>
        <h1 className="text-2xl font-semibold tracking-tight">{user ? "Choose a new password" : "Reset your password"}</h1>
      </div>

      {user ? (
        <ResetPasswordForm userId={user.id} />
      ) : (
        <div className="space-y-4 text-center text-sm">
          <p role="alert" className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-rose-700">
            {error === "browser"
              ? "Open the password reset link in the browser where you requested it, or request a new link."
              : "This password reset link is invalid or has expired. Request a new link to continue."}
          </p>
          <Link href="/login?mode=recovery" className="font-medium text-indigo-600 hover:underline">
            Request a new reset link
          </Link>
        </div>
      )}
      <Link href="/login" className="mt-5 block text-center text-sm text-slate-600 hover:underline">
        Back to sign in
      </Link>
    </div>
  );
}
