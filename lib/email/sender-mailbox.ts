import type { SupabaseClient } from "@supabase/supabase-js";
import { createTransport } from "nodemailer";
import { mailboxProviderConfig, type MailboxProvider } from "@/lib/email/mailbox-config";
import { openMailboxValue, sealMailboxValue } from "@/lib/email/mailbox-crypto";
import { mailboxTokens } from "@/lib/email/mailbox-oauth";
import type { EmailAttachment } from "@/lib/email/transactional";

interface SenderMailbox {
  id: string;
  user_id: string;
  provider: MailboxProvider;
  provider_subject: string;
  email: string;
  refresh_token: string | null;
  disconnected_at: string | null;
}

export function mailboxTokenPurpose(owner: string, provider: MailboxProvider, subject: string) {
  return `brieflock:mailbox-token:v1:${owner}:${provider}:${subject}`;
}

export async function activeSenderMailbox(supabase: SupabaseClient, userId: string) {
  const { data, error } = await supabase.from("sender_mailboxes").select("id, email, provider")
    .eq("user_id", userId).is("disconnected_at", null).not("refresh_token", "is", null)
    .maybeSingle<Pick<SenderMailbox, "id" | "email" | "provider">>();
  if (error) throw new Error("Unable to check the connected mailbox.");
  return data && mailboxProviderConfig(data.provider) ? data : null;
}

export async function sendFromMailbox(supabase: SupabaseClient, mailboxId: string, input: {
  to: string; subject: string; text: string; html?: string; attachments?: EmailAttachment[]; noticeId: string;
}) {
  const { data: mailbox, error } = await supabase.from("sender_mailboxes").select("*").eq("id", mailboxId).maybeSingle<SenderMailbox>();
  if (error || !mailbox?.refresh_token || mailbox.disconnected_at) throw new Error("The sender must reconnect their mailbox.");
  const { data: owner, error: ownerError } = await supabase.from("profiles").select("is_active").eq("id", mailbox.user_id).maybeSingle<{ is_active: boolean }>();
  if (ownerError || !owner?.is_active) throw new Error("The sending mailbox owner is inactive.");

  const purpose = mailboxTokenPurpose(mailbox.user_id, mailbox.provider, mailbox.provider_subject);
  const token = await mailboxTokens(mailbox.provider, {
    grant_type: "refresh_token", refresh_token: openMailboxValue(mailbox.refresh_token, purpose),
  });
  if (token.refresh_token) {
    const { error: refreshError } = await supabase.from("sender_mailboxes")
      .update({ refresh_token: sealMailboxValue(token.refresh_token, purpose) }).eq("id", mailboxId)
      .eq("refresh_token", mailbox.refresh_token).is("disconnected_at", null);
    if (refreshError) throw new Error("Unable to update mailbox authorization.");
  }

  const mime = await createTransport({ streamTransport: true, buffer: true, newline: "windows" }).sendMail({
    from: { address: mailbox.email, name: "" }, to: input.to, subject: input.subject,
    text: input.text, html: input.html,
    messageId: `<${input.noticeId}@${mailbox.email.slice(mailbox.email.lastIndexOf("@") + 1)}>`,
    attachments: input.attachments?.map((file) => ({ ...file, contentType: "application/octet-stream" })),
    disableFileAccess: true, disableUrlAccess: true,
  });
  if (!Buffer.isBuffer(mime.message)) throw new Error("Unable to encode the transfer email.");
  const message = mime.message;
  const gmail = mailbox.provider === "google";
  const response = await fetch(gmail ? "https://gmail.googleapis.com/gmail/v1/users/me/messages/send" : "https://graph.microsoft.com/v1.0/me/sendMail", {
    method: "POST",
    headers: { "Authorization": `Bearer ${token.access_token}`, "Content-Type": gmail ? "application/json" : "text/plain" },
    body: gmail ? JSON.stringify({ raw: message.toString("base64url") }) : message.toString("base64"),
    redirect: "manual", cache: "no-store", signal: AbortSignal.timeout(20000),
  });
  await response.body?.cancel();
  if (response.status !== (gmail ? 200 : 202)) {
    throw new Error(`The connected mailbox rejected the email (HTTP ${response.status}).`);
  }
}
