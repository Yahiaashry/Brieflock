import type { Metadata } from "next";
import Link from "next/link";
import { MailX, ShieldAlert } from "lucide-react";
import { InviteAcceptForm } from "@/components/auth/invite-accept-form";
import { Button } from "@/components/ui/button";
import { getInvitePreview, switchInviteAccountAction } from "@/app/(auth)/actions";
import { getServerAuth } from "@/lib/auth/server";

export const metadata: Metadata = { title: "Accept invitation" };
// The invite lookup runs before the session lookup and must see revocations immediately.
export const dynamic = "force-dynamic";

export default async function InviteAcceptPage({
  searchParams,
}: {
  searchParams: Promise<{ token?: string }>;
}) {
  const params = await searchParams;
  const { token } = params;
  const preview = await getInvitePreview(token);

  if (!preview || !token) {
    return (
      <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-10 text-center shadow-xl shadow-slate-900/5">
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-rose-50 text-rose-600">
          <ShieldAlert className="h-5.5 w-5.5" aria-hidden />
        </div>
        <h1 className="mt-5 text-lg font-semibold tracking-tight text-slate-900">
          This invitation is no longer valid
        </h1>
        <p className="mt-2 text-[13px] leading-6 text-slate-500">
          It may have expired, already been used, or been revoked by your firm
          administrator. Ask them to send a new invitation.
        </p>
        <Button asChild variant="secondary" className="mt-6">
          <Link href="/login">
            <MailX className="h-4 w-4" aria-hidden />
            Go to sign in
          </Link>
        </Button>
      </div>
    );
  }

  const { user, profile } = await getServerAuth();
  if (user && (user.email?.toLowerCase() !== preview.email.toLowerCase() || profile)) {
    const wrongEmail = user.email?.toLowerCase() !== preview.email.toLowerCase();
    return (
      <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-8 shadow-xl">
        <h1 className="text-lg font-semibold text-content">
          {wrongEmail ? "Switch accounts to accept the invitation" : "This account already belongs to a firm"}
        </h1>
        <p className="mt-2 text-sm text-muted">
          {wrongEmail
            ? `This invitation is for ${preview.email}. Sign in with that address to join ${preview.firm_name}.`
            : "Contact the firm administrator if you need help with your membership."}
        </p>
        {wrongEmail ? (
          <form action={switchInviteAccountAction.bind(null, token)} className="mt-5">
            <Button type="submit">Sign out and switch accounts</Button>
          </form>
        ) : (
          <Button asChild className="mt-5"><Link href="/cases">Go to your workspace</Link></Button>
        )}
      </div>
    );
  }

  const savedName = user?.user_metadata.full_name;
  return (
    <InviteAcceptForm
      token={token}
      preview={preview}
      signedIn={Boolean(user)}
      defaultName={typeof savedName === "string" ? savedName : ""}
    />
  );
}
