import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft, Mail } from "lucide-react";
import { disconnectSenderMailbox } from "./actions";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/page-header";
import { requireServerProfile } from "@/lib/auth/server";
import { activeSenderMailbox } from "@/lib/email/sender-mailbox";
import { enabledMailboxProviders } from "@/lib/email/mailbox-config";
import { adminClient } from "@/lib/supabase/admin";

export const metadata: Metadata = { title: "Sending mailbox" };

const messages: Record<string, string> = {
  connected: "Your mailbox is connected.", disconnected: "Your mailbox was disconnected.",
  unavailable: "This provider hasn’t been set up for BriefLock.",
  expired: "This connection expired or opened in a different browser session. Reconnect in this tab.",
  cancelled: "Mailbox authorization did not complete. Reconnect to try again.",
  denied: "The provider declined access. Reconnect using your sending address and review its consent screen.",
  "authorization-failed": "The provider could not complete authorization. Reconnect to try again.",
  "send-permission": "Sending permission was not granted. Reconnect and select the permission to send email.",
  "provider-config": "The provider rejected BriefLock’s app credentials. Contact the administrator before reconnecting.",
  "code-rejected": "The provider rejected this sign-in code. Start a new connection from this page.",
  "token-failed": "BriefLock could not finish exchanging the sign-in code with the provider. Try again.",
  "identity-failed": "BriefLock could not verify the sender’s email address. Try connecting again.",
  "save-failed": "BriefLock verified the sender but could not save the connection. Contact the administrator.",
  consent: "The provider didn’t grant ongoing access. Reconnect and approve sending permission.",
  failed: "We couldn’t update your mailbox. Try again.",
};
const providers = { google: "Gmail or Google Workspace", microsoft: "Outlook or Microsoft 365" };

export default async function SenderMailboxPage({ searchParams }: { searchParams: Promise<{ status?: string }> }) {
  const { profile } = await requireServerProfile();
  const { status } = await searchParams;
  const enabled = enabledMailboxProviders();
  const connected = enabled.length > 0 ? await activeSenderMailbox(adminClient(), profile.id) : null;

  return (
    <div className="max-w-2xl space-y-5">
      <Button asChild variant="ghost"><Link href="/transfers?tab=outgoing"><ArrowLeft className="h-4 w-4" aria-hidden /> Back to transfers</Link></Button>
      <PageHeader title="Sending mailbox" description="Send transfer emails from an address you control. Recipients can use any email provider." />
      {status && Object.hasOwn(messages, status) && <p role="status" className="rounded-lg bg-tint p-3 text-sm text-content">{messages[status]}</p>}
      <section className="space-y-4 rounded-xl border border-line bg-white p-5">
        {connected ? <>
          <div className="space-y-1">
            <p className="flex items-center gap-2 font-semibold text-content"><Mail className="h-4 w-4 text-brand" aria-hidden />{connected.email}</p>
            <p className="text-sm text-muted">Connected through {providers[connected.provider]}. Disconnecting pauses queued email from this mailbox.</p>
          </div>
          <form action={disconnectSenderMailbox}><Button variant="secondary" type="submit">Disconnect mailbox</Button></form>
        </> : enabled.length > 0 ? (
          <p className="text-sm text-muted">Connect the mailbox that should appear as the sender of transfer emails.</p>
        ) : <p className="text-sm text-muted">Gmail and Outlook connections are waiting for provider setup on this deployment.</p>}
        {enabled.length > 0 && <div className="flex flex-wrap gap-2">
          {enabled.map((provider) => <Button asChild variant={connected ? "secondary" : "default"} key={provider}>
            <a href={`/api/mailboxes/${provider}/connect`}>{connected?.provider === provider ? "Reconnect" : "Connect"} {providers[provider]}</a>
          </Button>)}
        </div>}
      </section>
    </div>
  );
}
