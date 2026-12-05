import { appOrigin } from "@/lib/app-origin";
import { adminClient } from "@/lib/supabase/admin";
import { emailIsConfigured, sendTransactionalEmail, type EmailAttachment } from "@/lib/email/transactional";
import { z } from "zod";
import { transferDeliveryEmail } from "@/lib/email/transfer-template";
import { deliveryCode, usesDemoDelivery } from "@/lib/transfers/delivery";
import { loadTransferKey, loadTransferPassphrase } from "@/lib/transfers/keys";
import { buildTransferAttachments, mailboxAttachmentLimit } from "@/lib/email/transfer-attachments";
import type { CaseRecord, Profile, Transfer } from "@/lib/types";
import { enabledMailboxProviders, type MailboxProvider } from "@/lib/email/mailbox-config";
import { sendFromMailbox } from "@/lib/email/sender-mailbox";

const noticesSchema = z.array(z.object({
  id: z.string().uuid(),
  topic: z.enum(["sent", "accepted", "rejected", "revoked", "denials", "unlock_code"]),
  reference_id: z.string().uuid(),
  attempts: z.number(),
  email: z.string().nullable(),
}));

const subjects = {
  sent: "A new BriefLock transfer is ready for review",
  accepted: "Your BriefLock transfer was accepted",
  rejected: "Your BriefLock transfer was rejected",
  revoked: "Access to a BriefLock transfer was revoked",
  denials: "Repeated document access denials in BriefLock",
  unlock_code: "Your BriefLock unlock code",
} satisfies Record<z.infer<typeof noticesSchema>[number]["topic"], string>;

export async function processWorkspaceNotices() {
  const legacyEmail = emailIsConfigured();
  if (!legacyEmail && enabledMailboxProviders().length === 0) return { delivered: 0, failed: 0, skipped: 0 };
  const supabase = adminClient();
  const { data, error } = await supabase.rpc("claim_workspace_notices");
  if (error) throw new Error("Unable to claim notifications.");
  const notices = noticesSchema.parse(data);

  const deliver = async (notice: z.infer<typeof noticesSchema>[number]) => {
    let submitted = false;
    if (notice.email && !usesDemoDelivery(notice.email)) {
      const path = notice.topic === "denials" ? "/audit" : `/transfers/${notice.reference_id}`;
      const url = new URL(path, appOrigin()).toString();
      let senderMailboxId: string | null = null;
      let mailboxRequired = false;
      let message: { subject: string; text: string; html?: string; attachments?: EmailAttachment[] } | null = {
        subject: subjects[notice.topic],
        text: `Sign in to BriefLock for details: ${url}`,
      };
      if (notice.topic === "sent" || notice.topic === "unlock_code") {
        const [transfer, recipient] = await Promise.all([
          supabase.from("transfers").select("status, message, email_protected, attachment_delivery, sender_key_required, recipient_key_delivery, recipient_user_ids, to_firm_id, sender_mailbox_id, sender_mailbox_required, mailbox:sender_mailboxes!transfers_sender_mailbox_id_fkey(provider), sender:firms!transfers_from_firm_id_fkey(name), matter:cases!transfers_case_id_fkey(id, firm_id, allow_l3_download)")
            .eq("id", notice.reference_id).maybeSingle<Pick<Transfer, "status" | "message" | "email_protected" | "sender_key_required" | "recipient_key_delivery" | "recipient_user_ids" | "to_firm_id"> & {
              attachment_delivery: boolean;
              sender_mailbox_id: string | null;
              sender_mailbox_required: boolean;
              mailbox: { provider: MailboxProvider } | null;
              sender: { name: string } | null;
              matter: Pick<CaseRecord, "id" | "firm_id" | "allow_l3_download"> | null;
            }>(),
          supabase.from("workspace_notifications").select("profile:profiles!workspace_notifications_recipient_id_fkey(id, email, firm_id, is_active, clearance_level)")
            .eq("id", notice.id).single<{ profile: Pick<Profile, "id" | "email" | "firm_id" | "is_active" | "clearance_level"> | null }>(),
        ]);
        if (transfer.error || recipient.error) throw new Error("Unable to prepare transfer email.");
        const item = transfer.data;
        const person = recipient.data?.profile;
        if (!item || !person?.is_active || person.email !== notice.email || person.firm_id !== item.to_firm_id ||
          !item.recipient_user_ids.includes(person.id) || !["sent", "accepted"].includes(item.status)) {
          message = null;
        } else if (item.email_protected) {
          senderMailboxId = item.sender_mailbox_id ?? null;
          mailboxRequired = Boolean(item.sender_mailbox_required);
          if (mailboxRequired && !senderMailboxId) throw new Error("The transfer's sending mailbox is unavailable.");
          const sender = item.sender?.name ?? "A BriefLock firm";
          const senderKey = item.recipient_key_delivery ? "delivered" : item.sender_key_required ? "manual" : undefined;
          if (notice.topic === "unlock_code") {
            message = null;
            if (item.status === "accepted" && item.attachment_delivery && senderKey !== "manual") {
              const code = senderKey === "delivered"
                ? await loadTransferPassphrase(supabase, notice.reference_id) : deliveryCode(notice.reference_id, person.id);
              message = transferDeliveryEmail(url, code, sender, { unlockEmail: true, senderKey });
            }
          } else if (item.attachment_delivery) {
            if (!item.matter) throw new Error("Unable to verify the case attachment policy.");
            const code = item.sender_key_required
              ? await loadTransferKey(supabase, notice.reference_id) : deliveryCode(notice.reference_id, person.id);
            const { attachments, portalOnly } = await buildTransferAttachments(supabase, {
              transferId: notice.reference_id, caseItem: item.matter, clearance: person.clearance_level, code,
              limitBytes: mailboxAttachmentLimit(item.mailbox?.provider),
            });
            message = {
              ...transferDeliveryEmail(url, null, sender, { note: item.message, attachmentNames: attachments.map((file) => file.filename), portalOnly, senderKey }),
              attachments,
            };
          } else {
            message = transferDeliveryEmail(url, deliveryCode(notice.reference_id, person.id), sender, { note: item.message });
          }
        }
      }
      if (message) {
        if (senderMailboxId) {
          await sendFromMailbox(supabase, senderMailboxId, { ...message, to: notice.email, noticeId: notice.id });
        } else if (legacyEmail && !mailboxRequired) {
          const delivery = await sendTransactionalEmail({ ...message, to: notice.email, idempotencyKey: `workspace-notice/${notice.id}` });
          if (delivery !== "sent") throw new Error("Email delivery did not complete.");
        } else {
          throw new Error("No email provider is configured for this notification.");
        }
        submitted = true;
      }
    }

    const { error: updateError } = await supabase.from("workspace_notifications")
      .update({ delivered_at: new Date().toISOString() })
      .eq("id", notice.id)
      .eq("attempts", notice.attempts);
    if (updateError) throw new Error("Could not acknowledge delivered notification.");
    return submitted;
  };

  let delivered = 0;
  let failed = 0;
  for (let index = 0; index < notices.length; index += 2) {
    const outcomes = await Promise.allSettled(notices.slice(index, index + 2).map(deliver));
    for (const outcome of outcomes) {
      if (outcome.status === "rejected") failed++;
      else if (outcome.value) delivered++;
    }
  }
  return { delivered, failed, skipped: notices.length - delivered - failed };
}
